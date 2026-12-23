// Pass prompts from the local editor to a text-to-motion provider on this
// computer. The page's own origin is the only one it answers, and hosted
// builds never mount it. See docs/prompted-motion.md.
import {request} from 'node:http'

const route='/motion-prompt/'
const loopback=['127.0.0.1','::1','::ffff:127.0.0.1']
function providerPort(){
  const port=Number(process.env.HUMANOIT_MOTION_PORT||5880)
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('HUMANOIT_MOTION_PORT must be a port from 1024 to 65535.')
  return port
}

export function promptedMotion(port=providerPort(),wait={status:5000,motions:180000}){
  return function prompted(req,res){
    const fail=(code,error)=>{
      if(res.headersSent)return res.destroy()
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({error}))
    }
    const {host,origin}=req.headers,site=req.headers['sec-fetch-site'],post=req.method==='POST'
    if(!loopback.includes(req.socket.remoteAddress)||!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)||
      origin&&origin!=='http://'+host||site&&site!=='same-origin'||
      post&&!/^application\/json\b/.test(req.headers['content-type']))return fail(403,'Use the local editor.')
    const path=req.url.slice(route.length)
    if(req.method+' '+path!=='GET status'&&req.method+' '+path!=='POST motions')return fail(404,'Not found.')
    const headers={Host:'127.0.0.1:'+port}
    if(post){
      const size=Number(req.headers['content-length'])
      if(!(size>0&&size<=8192))return fail(413,'Use a shorter prompt.')
      headers['Content-Length']=size
      headers['Content-Type']='application/json'
    }
    const upstream=request({host:'127.0.0.1',port,path:'/'+path,method:req.method,headers},reply=>{
      // Relay an answer or an error to a prompt. Anything else is a fault in
      // the provider, or another program on its port.
      const {statusCode}=reply,known=statusCode===200||post&&statusCode>=400&&statusCode<600
      res.writeHead(known?statusCode:502,{'Content-Type':post&&statusCode===200?'model/gltf-binary':'application/json',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        ...(reply.headers['content-length']?{'Content-Length':reply.headers['content-length']}:{})})
      reply.pipe(res)
      reply.on('error',()=>res.destroy())
    })
    const late=setTimeout(()=>upstream.destroy(Object.assign(Error(),{code:'ETIMEDOUT'})),wait[path])
    upstream.on('error',({code})=>code==='ECONNREFUSED'?fail(503,'The motion provider is not running.'):
      code==='ETIMEDOUT'?fail(504,'The motion provider took too long.'):fail(502,'The motion provider stopped before it finished.'))
    res.on('close',()=>{clearTimeout(late);upstream.destroy()})
    if(post)req.pipe(upstream)
    else upstream.end()
  }
}

// The development profiles run on Vite instead of the static server.
export const promptedMotionPlugin={name:'humanoit-prompted-motion',configureServer(server){
  const prompted=promptedMotion()
  server.middlewares.use((req,res,next)=>req.url.startsWith(route)?prompted(req,res):next())
}}
