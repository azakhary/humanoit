import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer,request} from 'node:http'
import {registerHooks} from 'node:module'
import {once} from 'node:events'
import {webServer} from '../../deploy/web.mjs'
import {promptedMotion} from '../../services/motion-prompt.mjs'

// The importer needs character tables. Hand its input back instead.
const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/src/motion/external.js'))return {format:'module',shortCircuit:true,source:'export const readMotion=bytes=>Buffer.from(bytes)'}
  return next(url,ctx)
}})
const {promptStatus,makeMotion}=await import('../../src/motion/prompted.js')
hooks.deregister()

async function listen(t,server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  return server.address().port
}
async function editor(t,handler,wait){
  const seen=[]
  const port=await listen(t,createServer(async(req,res)=>{
    let body=''
    for await(const part of req)body+=part
    seen.push({method:req.method,url:req.url,origin:req.headers.origin,body})
    handler(req,res)
  }))
  const origin='http://127.0.0.1:'+await listen(t,webServer({motion:promptedMotion(port,wait)}))
  return {origin,seen}
}
// Call the editor's own code as its page would.
const {fetch}=globalThis
function page(t,origin){
  t.after(()=>{globalThis.fetch=fetch})
  globalThis.fetch=(path,options)=>fetch(origin+path,options)
}
const json={'Content-Type':'application/json'}
const answer=(res,code,body)=>res.writeHead(code,json).end(JSON.stringify(body))
const clip=Buffer.from('glTF\0\xff\r\n','latin1')

test('a prompt reaches the provider and its clip comes back unchanged',async t=>{
  // A wrong content type must not turn an answer into a page.
  const {origin,seen}=await editor(t,(req,res)=>res.writeHead(200,{'Content-Type':'text/html'}).end(req.method==='POST'?clip:'{"ready":true}'))
  const status=await fetch(origin+'/motion-prompt/status')
  assert.equal(status.headers.get('content-type'),'application/json')
  const made=await fetch(origin+'/motion-prompt/motions',{method:'POST',headers:{...json,Origin:origin},body:'{}'})
  assert.equal(made.headers.get('content-type'),'model/gltf-binary')
  assert.equal(made.headers.get('x-content-type-options'),'nosniff')
  page(t,origin)
  assert.equal((await promptStatus()).state,'ready')
  assert.deepEqual(await makeMotion('waves',4),clip)
  assert.deepEqual(seen.map(s=>[s.method,s.url,s.origin,s.body]),[['GET','/status',undefined,''],['POST','/motions',undefined,'{}'],
    ['GET','/status',undefined,''],['POST','/motions',undefined,'{"prompt":"waves","seconds":4}']])
})
test('other sites, other paths and oversized prompts never reach the provider',async t=>{
  const {origin,seen}=await editor(t,(_,res)=>res.end())
  const post=(path,options)=>fetch(origin+'/motion-prompt/'+path,{method:'POST',headers:json,body:'{}',...options}).then(r=>r.status)
  assert.equal(await post('motions',{headers:{...json,Origin:'https://example.com'}}),403)
  assert.equal(await post('motions',{headers:{...json,'Sec-Fetch-Site':'cross-site'}}),403)
  assert.equal(await post('motions',{headers:{'Content-Type':'text/plain'}}),403)
  assert.equal(await post('motions',{body:'x'.repeat(8193)}),413)
  assert.equal(await post('status'),404)
  assert.equal(await fetch(origin+'/motion-prompt/..%2fsecret').then(r=>r.status),404)
  // A page that points its own name at this computer keeps that name.
  for(const host of ['example.com','example.localhost','127.0.0.1.example.com','localhost.example.com:80']){
    const [reply]=await once(request(origin+'/motion-prompt/status',{headers:{Host:host}}).end(),'response')
    assert.equal(reply.resume().statusCode,403)
  }
  assert.equal(seen.length,0)
})
test('the panel can tell what is wrong with a provider',async t=>{
  let reply
  const {origin}=await editor(t,(req,res)=>reply(res),{status:100,motions:100})
  page(t,origin)
  const status=async handler=>{reply=handler;return promptStatus()}
  assert.equal((await status(res=>answer(res,200,{ready:false,error:null}))).state,'loading')
  assert.deepEqual(await status(res=>answer(res,200,{ready:false,error:'Out of memory.'})),{state:'failed',error:'Out of memory.'})
  assert.deepEqual(await status(res=>answer(res,500,{error:'Out of memory.'})),{state:'failed',error:'Out of memory.'})
  // A provider that makes one clip at a time cannot answer meanwhile.
  assert.equal((await status(()=>{})).state,'loading')
  // Nor does one that trickles hold the panel up.
  const trickle=res=>{const drip=setInterval(()=>res.write(' '),20);res.on('close',()=>clearInterval(drip))}
  assert.equal((await status(trickle)).state,'failed')
  // Another program on the port is not a missing route.
  for(const code of [302,404])assert.equal((await status(res=>res.writeHead(code).end('<html>'))).state,'failed')
  assert.deepEqual(await status(res=>res.end('<html>')),{state:'failed',error:undefined})
  const message=async handler=>{reply=handler;return makeMotion('waves',4).then(()=>'made',e=>e.status+' '+e.message)}
  assert.equal(await message(res=>answer(res,400,{error:'Use at most 8 actions.'})),'400 Use at most 8 actions.')
  assert.match(await message(res=>answer(res,422,{error:{code:7}})),/^422 .*an error \(422\)/)
  assert.match(await message(()=>{}),/^504 .*too long/)
  assert.match(await message(trickle),/stopped/)
  assert.match(await message(res=>res.destroy()),/^502 .*stopped/)
  assert.match(await message(res=>{res.writeHead(200,{'Content-Length':100}).write('glTF');setTimeout(()=>res.destroy(),20)}),/stopped/)
  for(const body of ['','<html>'])assert.match(await message(res=>res.end(body)),/not return a GLB/)
})
test('a provider that is off can be started later, and a hosted editor has no route',async t=>{
  const gone=createServer(),port=await listen(t,gone)
  gone.close();await once(gone,'close')
  page(t,'http://127.0.0.1:'+await listen(t,webServer({motion:promptedMotion(port)})))
  assert.equal((await promptStatus()).state,'off')
  await assert.rejects(makeMotion('waves',4),/not running/)
  // Some hosts answer every unknown path with a page.
  for(const hosted of [webServer(),createServer((_,res)=>res.writeHead(200,{'Content-Type':'text/html'}).end('<html>'))]){
    page(t,'http://127.0.0.1:'+await listen(t,hosted))
    assert.equal((await promptStatus()).state,'none')
  }
})
test('a prompt that nobody waits for is dropped',async t=>{
  let closed
  const {origin,seen}=await editor(t,(_,res)=>{closed=once(res,'close')})
  const leave=new AbortController()
  const made=fetch(origin+'/motion-prompt/motions',{method:'POST',headers:json,body:'{}',signal:leave.signal})
  while(!closed)await new Promise(r=>setTimeout(r,5))
  leave.abort()
  await assert.rejects(made)
  await closed
  assert.equal(seen.length,1)
})
