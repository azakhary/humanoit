// Synthetic MCP servers and fixtures only. No provider, browser or account is contacted.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {MeshoptEncoder} from 'meshoptimizer/meshopt_encoder.module.js'
import {keyStore,keysMiddleware} from '../../services/api-keys.mjs'
import {createWizardService} from '../../services/wizard.mjs'
import {createService} from '../../services/hair-studio.mjs'
import {createLipService} from '../../services/lips.mjs'
import {McpError,flowImage,mcpStatus,plainGlb,rigAdvice,tripoArguments,tripoFailure,tripoImport,tripoLogin,tripoLogout,tripoLowPoly,tripoPoll,tripoModel,tripoRemesh,tripoRig,tripoTask} from '../../services/mcp-providers.mjs'
import {objFaces,parse,requestKey,run} from '../../scripts/tripo-mcp.mjs'

const front='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const left='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAI/ScL1ZAAAAABJRU5ErkJggg=='
const pixel={mimeType:'image/png',data:front.split(',')[1]}
const signal=new AbortController().signal
async function temp(t,name){
  const dir=await mkdtemp(join(tmpdir(),name))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
function glb(scene,binary){
  let json=Buffer.from(JSON.stringify(scene))
  json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,0x20)])
  const bin=Buffer.concat([binary,Buffer.alloc((4-binary.length%4)%4)])
  const head=Buffer.alloc(20),chunk=Buffer.alloc(8)
  head.write('glTF',0,'latin1');head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+bin.length,8)
  head.writeUInt32LE(json.length,12);head.writeUInt32LE(0x4e4f534a,16)
  chunk.writeUInt32LE(bin.length,0);chunk.writeUInt32LE(0x004e4942,4)
  return Buffer.concat([head,json,chunk,bin])
}
function fakeMcp(){
  const calls=[]
  return {calls,McpError,
    mcpStatus:()=>({flowMcp:true,tripoMcp:true}),
    async flowImage(input){calls.push(['flowImage',input]);input.submitted?.();return pixel},
    async tripoSubmit(input){calls.push(['tripoSubmit',input]);input.submitted?.();return 'mcp-'+input.requestId},
    async tripoPoll(input){calls.push(['tripoPoll',input]);return input.task.startsWith('0')?{progress:40}:glb({asset:{version:'2.0'}},Buffer.alloc(4))}}
}

test('the connection choice is saved beside the keys and defaults to the API key',async t=>{
  const dir=await temp(t,'humanoit-mcp-keys-')
  const store=keyStore(dir)
  store.save({gemini:'gemini-fixture',geminiSource:'mcp',tripoSource:'mcp'})
  assert.deepEqual(keyStore(dir).status(),{gemini:true,tripo:false,geminiSource:'mcp',tripoSource:'mcp'})
  store.save({geminiSource:'key'})
  assert.deepEqual(store.status(),{gemini:true,tripo:false,tripoSource:'mcp'})
  assert.equal(store.read().gemini,'gemini-fixture')
  for(const bad of [{geminiSource:'flow'},{tripoSource:true},{tripoSource:null}])assert.throws(()=>store.save(bad))
})

test('the connection route reports MCP readiness and starts only known actions',async t=>{
  const dir=await temp(t,'humanoit-mcp-route-')
  const actions=[]
  const mcp={mcpStatus:()=>({flowMcp:true,tripoMcp:false}),
    async tripoLogin(where){actions.push(['login',where]);return {flowMcp:true,tripoMcp:true}},
    async tripoLogout(){throw new McpError('Signed out elsewhere.')}}
  const server=createServer(keysMiddleware(keyStore(dir),mcp))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const headers={'X-Humanoit':'settings','Content-Type':'application/json',Origin:url}
  const post=body=>fetch(url+'/mcp',{method:'POST',headers,body:JSON.stringify(body)})
  assert.equal((await fetch(url+'/mcp')).status,403)
  assert.deepEqual(await (await fetch(url+'/mcp',{headers:{'X-Humanoit':'settings'}})).json(),{flowMcp:true,tripoMcp:false})
  assert.equal((await post({action:'buy-credits'})).status,400)
  assert.deepEqual(await (await post({action:'tripo-login'})).json(),{flowMcp:true,tripoMcp:true})
  assert.deepEqual(actions,[['login',dir]])
  const failed=await post({action:'tripo-logout'})
  assert.equal(failed.status,400)
  assert.deepEqual(await failed.json(),{error:'Signed out elsewhere.'})
  assert.equal((await fetch(url+'/other',{headers:{'X-Humanoit':'settings'}})).status,404)
})

test('New Human uses Flow MCP and Tripo MCP without API keys, and keys still work after switching back',async t=>{
  const dir=await temp(t,'humanoit-mcp-wizard-')
  const mcp=fakeMcp(),fetched=[]
  const env={integrations:{geminiSource:'mcp',tripoSource:'mcp'}}
  const service=createWizardService(env,dir,async(url,opts)=>{
    fetched.push(url)
    return Response.json(url.includes('generateContent')?{candidates:[{content:{parts:[{inlineData:pixel}]}}]}:{data:{status:'running',progress:5}})
  },mcp)
  const request={requestId:randomUUID(),images:[front,left],prompt:'Standing adult',aspectRatio:'9:16'}
  assert.deepEqual(await service.generate(request,signal),{image:front})
  const [,flow]=mcp.calls[0]
  assert.deepEqual(flow.images,[pixel,{mimeType:'image/png',data:left.split(',')[1]}])
  assert.deepEqual([flow.prompt,flow.aspectRatio,flow.imageSize],['Standing adult','9:16','2K'])
  await assert.rejects(service.generate(request,signal),/Already submitted/)
  await assert.rejects(service.generate({...request,requestId:randomUUID(),images:[front,left,front,left]},signal),/up to 3 references/)

  const scan={requestId:randomUUID(),images:{front,left},nodeId:'head'}
  assert.deepEqual(await service.scan(scan,signal),{task:'mcp-'+scan.requestId})
  const [,submit]=mcp.calls[1]
  assert.deepEqual(submit.files.map(file=>file.view),['front','left'])
  assert.deepEqual(submit.body,{model:'v3.5-20261108',geometry_quality:'detailed',face_limit:5000000,export_uv:false,texture:false,pbr:false})
  assert.deepEqual(await service.scan(scan,signal),{task:'mcp-'+scan.requestId})
  assert.equal(mcp.calls.length,2)
  assert.deepEqual(await service.poll({task:'mcp-0'+randomUUID().slice(1)},signal),{progress:40})
  assert.equal(fetched.length,0)

  // Back to keys: new work uses the key, an MCP task still resumes through MCP.
  env.integrations={}
  await assert.rejects(service.generate({...request,requestId:randomUUID()},signal),/Add your Gemini key/)
  env.GEMINI_API_KEY='fake-google-key'
  env.TRIPO_API_KEY='fake-tripo-key'
  assert.deepEqual(await service.generate({...request,requestId:randomUUID()},signal),{image:front})
  assert.deepEqual(await service.poll({task:randomUUID()},signal),{progress:5})
  assert.equal(fetched.length,2)
  assert.ok(Buffer.isBuffer(await service.poll({task:'mcp-f'+randomUUID().slice(1)},signal)))
  env.integrations={tripoEnabled:false}
  await assert.rejects(service.poll({task:'mcp-'+randomUUID()},signal),/Enable Tripo/)
  mcp.tripoPoll=async()=>{throw new McpError('Sign in to Tripo MCP in Settings → Tripo.')}
  env.integrations={}
  await assert.rejects(service.poll({task:'mcp-'+randomUUID()},signal),/Sign in to Tripo MCP/)
})

test('Hair Studio and lip textures follow the same connection choice',async t=>{
  const dir=await temp(t,'humanoit-mcp-hair-')
  const mcp=fakeMcp()
  const env={integrations:{geminiSource:'mcp',tripoSource:'mcp'}}
  const refuse=()=>assert.fail('Unexpected provider request')
  const hair=createService(env,dir,refuse,mcp)
  assert.deepEqual([hair.status.concept,hair.status.shape],[true,true])
  assert.deepEqual(await hair.submit('concept',{requestId:randomUUID(),prompt:'short bob',variant:0}),{image:front})
  assert.match(mcp.calls[0][1].prompt,/short bob/)
  const requestId=randomUUID()
  assert.deepEqual(await hair.submit('shape',{requestId,image:front}),{task:'mcp-'+requestId})
  assert.deepEqual(mcp.calls[1][1].files,[{view:'front',...pixel}])
  const multi=randomUUID()
  await hair.submit('shape',{requestId:multi,image:front,key:'lime',extra:{back:left}})
  assert.deepEqual(mcp.calls[2][1].files.map(file=>file.view),['front','back'])
  assert.equal(mcp.calls[2][1].body.model,'P2-20260801')
  assert.deepEqual(await hair.poll('mcp-0'+randomUUID().slice(1)),{progress:40})
  mcp.mcpStatus=()=>({flowMcp:false,tripoMcp:false})
  assert.deepEqual([hair.status.concept,hair.status.shape],[false,false])
  const lips=createLipService(env,refuse,mcp)
  assert.equal(lips.status.available,false)
  mcp.mcpStatus=()=>({flowMcp:true,tripoMcp:true})
  assert.equal(lips.status.available,true)
})

test('Tripo request settings translate to MCP arguments',()=>{
  assert.deepEqual(tripoArguments({model:'v3.5-20261108',geometry_quality:'detailed',face_limit:5000000,export_uv:false,texture:false,pbr:false}),
    {family:'hd',model_version:'v3.5-20261108',texture:false,face_limit:5000000,geometry_quality:'detailed'})
  assert.deepEqual(tripoArguments({model:'P2-20260801',quad:false,face_limit:5000,texture:true,texture_quality:'standard',texture_alignment:'original_image',pbr:false,model_seed:1}),
    {family:'smart_mesh',model_version:'Nexus-v2.0-20260801',texture:true,face_limit:5000,quad:false,texture_quality:'standard',pbr:false})
})

test('compressed Studio exports become ordinary GLB and plain files pass through',async()=>{
  await MeshoptEncoder.ready
  const points=new Uint16Array([0,0,0,0, 65535,0,0,0, 0,65535,0,0, 0,0,65535,0])
  const indices=new Uint16Array([0,1,2,0,2,3])
  const packedPoints=MeshoptEncoder.encodeGltfBuffer(new Uint8Array(points.buffer),4,8,'ATTRIBUTES')
  const packedIndices=MeshoptEncoder.encodeGltfBuffer(new Uint8Array(indices.buffer),6,2,'TRIANGLES')
  const pad=(4-packedPoints.length%4)%4
  const binary=Buffer.concat([packedPoints,Buffer.alloc(pad),packedIndices])
  const name='EXT_meshopt_compression'
  const file=glb({asset:{version:'2.0'},extensionsUsed:['KHR_mesh_quantization',name],extensionsRequired:['KHR_mesh_quantization',name],
    buffers:[{byteLength:binary.length},{byteLength:44,extensions:{[name]:{fallback:true}}}],
    bufferViews:[
      {buffer:1,byteOffset:0,byteLength:32,byteStride:8,extensions:{[name]:{buffer:0,byteOffset:0,byteLength:packedPoints.length,byteStride:8,count:4,mode:'ATTRIBUTES'}}},
      {buffer:1,byteOffset:32,byteLength:12,extensions:{[name]:{buffer:0,byteOffset:packedPoints.length+pad,byteLength:packedIndices.length,byteStride:2,count:6,mode:'TRIANGLES'}}}],
    accessors:[{bufferView:0,componentType:5123,normalized:true,count:4,type:'VEC3'},{bufferView:1,componentType:5123,count:6,type:'SCALAR'}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],nodes:[{mesh:0}]},binary)
  const plain=await plainGlb(file)
  assert.equal(plain.readUInt32LE(8),plain.length)
  const size=plain.readUInt32LE(12),scene=JSON.parse(plain.toString('utf8',20,20+size))
  assert.deepEqual(scene.extensionsUsed,['KHR_mesh_quantization'])
  assert.deepEqual(scene.buffers,[{byteLength:44}])
  assert.deepEqual(scene.bufferViews,[{buffer:0,byteOffset:0,byteLength:32,byteStride:8},{buffer:0,byteOffset:32,byteLength:12}])
  const data=plain.subarray(size+28)
  assert.deepEqual(new Uint16Array(data.buffer.slice(data.byteOffset,data.byteOffset+32)),points)
  // Triangle order may rotate within a triangle. The same triangles remain.
  const decoded=[...new Uint16Array(data.buffer.slice(data.byteOffset+32,data.byteOffset+44))]
  const triangles=list=>[list.slice(0,3),list.slice(3)].map(tri=>[...tri].sort().join()).sort()
  assert.deepEqual(triangles(decoded),triangles([...indices]))
  assert.equal(await plainGlb(plain),plain)
  await assert.rejects(plainGlb(file.subarray(0,file.length-4)),/complete GLB/)
})

test('Flow MCP draws through a local stdio server, caps credits at zero and leaves no files',async t=>{
  const dir=await temp(t,'humanoit-mcp-flow-')
  const output=join(dir,'scene-01.png'),log=join(dir,'calls.json'),entry=join(dir,'flow.mjs')
  await writeFile(entry,String.raw`
    import {appendFileSync,existsSync,writeFileSync} from 'node:fs'
    const reply=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n')
    const text=value=>({content:[{type:'text',text:JSON.stringify(value)}]})
    let buffer=''
    process.stdin.setEncoding('utf8').on('data',chunk=>{
      buffer+=chunk
      for(let end;(end=buffer.indexOf('\n'))>=0;){
        const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1)
        if(message.method==='initialize')reply(message.id,{protocolVersion:message.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'flow-fixture',version:'1'}})
        if(message.method!=='tools/call')continue
        const {name,arguments:args}=message.params
        appendFileSync("LOG",JSON.stringify([name,args,name==='flow_generate'&&args.scenes[0].reference_images.every(existsSync)])+'\n')
        if(name==='flow_status')reply(message.id,text({flow:{signedIn:process.env.FIXTURE_SIGNED_OUT!=='1',inProject:true}}))
        if(name==='flow_generate')reply(message.id,text({jobs:[{id:'job-1'}]}))
        if(name==='flow_wait'){
          writeFileSync("OUT",Buffer.from("PIXEL",'base64'))
          reply(message.id,text({finished:true,jobs:[{id:'job-1',status:'done',files:["OUT"]}]}))
        }
      }
    })
  `.replace('"LOG"',JSON.stringify(log)).replaceAll('"OUT"',JSON.stringify(output)).replace('"PIXEL"',JSON.stringify(pixel.data)))
  process.env.HUMANOIT_FLOW_MCP=entry
  t.after(()=>{delete process.env.HUMANOIT_FLOW_MCP;delete process.env.FIXTURE_SIGNED_OUT})
  assert.equal(mcpStatus(dir).flowMcp,true)
  let submitted=0
  const image=await flowImage({images:[pixel,pixel],prompt:'A plain portrait',aspectRatio:'3:4',imageSize:'2K',signal,submitted:()=>submitted++})
  assert.deepEqual(image,pixel)
  assert.equal(submitted,1)
  const calls=(await readFile(log,'utf8')).trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(calls.map(call=>call[0]),['flow_status','flow_generate','flow_wait'])
  const [,queued,referencesExisted]=calls[1],scene=queued.scenes[0]
  assert.equal(referencesExisted,true)
  assert.deepEqual([queued.max_credits,scene.max_credits,scene.type,scene.aspect_ratio,scene.download_quality],[0,0,'image','3:4','upscaled'])
  assert.equal(scene.reference_images.length,2)
  await assert.rejects(stat(scene.reference_images[0]),{code:'ENOENT'})
  await assert.rejects(stat(output),{code:'ENOENT'})
  await assert.rejects(flowImage({images:[pixel,pixel,pixel,pixel],prompt:'x'}),/up to 3 reference images/)
  process.env.FIXTURE_SIGNED_OUT='1'
  await assert.rejects(flowImage({images:[],prompt:'x',submitted:()=>submitted++}),/Sign in to Google/)
  assert.equal(submitted,1)
  process.env.HUMANOIT_FLOW_MCP=join(dir,'missing.mjs')
  assert.equal(mcpStatus(dir).flowMcp,false)
  await assert.rejects(flowImage({images:[],prompt:'x'}),/not installed/)
})

test('Tripo MCP sign-in stores its token privately and sign-out removes it',async t=>{
  const dir=await temp(t,'humanoit-mcp-oauth-')
  const settings=join(dir,'settings'),seen=[]
  const server=createServer(async(req,res)=>{
    const base='http://127.0.0.1:'+server.address().port,url=new URL(req.url,base)
    seen.push(req.method+' '+url.pathname)
    const send=(value,code=200)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(value))}
    if(url.pathname.startsWith('/.well-known/oauth-protected-resource'))return send({resource:base+'/mcp',authorization_servers:[base]})
    if(url.pathname.startsWith('/.well-known/oauth-authorization-server'))return send({issuer:base,authorization_endpoint:base+'/authorize',
      token_endpoint:base+'/token',registration_endpoint:base+'/register',response_types_supported:['code'],code_challenge_methods_supported:['S256']})
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const body=Buffer.concat(chunks).toString()
    if(url.pathname==='/register')return send({client_id:'synthetic-client',...JSON.parse(body)},201)
    if(url.pathname==='/token'&&new URLSearchParams(body).get('code')==='synthetic-code')
      return send({access_token:'synthetic-access',token_type:'Bearer',refresh_token:'synthetic-refresh',expires_in:3600})
    send({error:'not_found'},404)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/mcp'
  assert.equal(mcpStatus(settings).tripoMcp,false)
  // The stand-in browser approves at once and follows the loopback redirect.
  const approve=async link=>{
    assert.equal(link.pathname,'/authorize')
    assert.equal(link.searchParams.get('client_id'),'synthetic-client')
    assert.equal(link.searchParams.get('code_challenge_method'),'S256')
    const back=new URL(link.searchParams.get('redirect_uri'))
    assert.equal(back.hostname,'127.0.0.1')
    back.searchParams.set('code','synthetic-code')
    back.searchParams.set('state',link.searchParams.get('state'))
    assert.equal((await fetch(back)).status,200)
  }
  assert.deepEqual(await tripoLogin(settings,{open:approve,url}),{...mcpStatus(settings),tripoMcp:true})
  assert.deepEqual(await readdir(settings),['tripo-mcp.json'])
  const saved=JSON.parse(await readFile(join(settings,'tripo-mcp.json'),'utf8'))
  assert.deepEqual(Object.keys(saved),['client','tokens','savedAt'])
  if(process.platform!=='win32')assert.equal((await stat(join(settings,'tripo-mcp.json'))).mode&0o777,0o600)
  // A cancelled sign-in keeps the previous one.
  const cancel=async link=>{
    const back=new URL(link.searchParams.get('redirect_uri'))
    back.searchParams.set('error','access_denied')
    assert.equal((await fetch(back)).status,400)
  }
  await assert.rejects(tripoLogin(settings,{open:cancel,url}),/not completed/)
  assert.equal(mcpStatus(settings).tripoMcp,true)
  assert.equal((await tripoLogout(settings)).tripoMcp,false)
  assert.deepEqual(await readdir(settings),[])
  assert.ok(seen.includes('POST /register')&&seen.includes('POST /token'))
})

// A stand-in for Tripo: OAuth with single-use refresh tokens and a JSON MCP endpoint.
async function tripoStandIn(t,tools={}){
  const state={access:'access-1',refresh:'refresh-1',refreshes:0,unauthorized:0,calls:[],refuse:false}
  const server=createServer(async(req,res)=>{
    const base='http://127.0.0.1:'+server.address().port,url=new URL(req.url,base)
    const send=(value,code=200,headers={})=>{res.writeHead(code,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(value))}
    if(url.pathname.startsWith('/.well-known/oauth-protected-resource'))return send({resource:base+'/mcp',authorization_servers:[base]})
    if(url.pathname.startsWith('/.well-known/oauth-authorization-server'))return send({issuer:base,authorization_endpoint:base+'/authorize',
      token_endpoint:base+'/token',registration_endpoint:base+'/register',response_types_supported:['code'],code_challenge_methods_supported:['S256']})
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const body=Buffer.concat(chunks).toString()
    if(url.pathname==='/token'){
      const form=new URLSearchParams(body)
      if(state.refuse||form.get('grant_type')!=='refresh_token'||form.get('refresh_token')!==state.refresh)return send({error:'invalid_grant'},400)
      state.refreshes++
      state.access='access-'+(state.refreshes+1)
      state.refresh='refresh-'+(state.refreshes+1)
      return send({access_token:state.access,token_type:'Bearer',refresh_token:state.refresh,expires_in:3600})
    }
    if(url.pathname!=='/mcp'||req.method!=='POST')return send({error:'not_found'},req.method==='POST'?404:405)
    if(req.headers.authorization!=='Bearer '+state.access){
      state.unauthorized++
      return send({error:'invalid_token'},401,{'WWW-Authenticate':'Bearer error="invalid_token"'})
    }
    const message=JSON.parse(body)
    if(message.method==='initialize')return send({jsonrpc:'2.0',id:message.id,result:{protocolVersion:message.params.protocolVersion,
      capabilities:{tools:{}},serverInfo:{name:'synthetic-tripo',version:'1'}}})
    if(message.id===undefined){res.writeHead(202);return res.end()}
    const {name,arguments:args}=message.params
    state.calls.push([name,args])
    const reply=tools[name]?.(args)
    send({jsonrpc:'2.0',id:message.id,result:reply?.rejected?{isError:true,content:[{type:'text',text:reply.rejected}]}:
      {content:[{type:'text',text:JSON.stringify(reply??{})}]}})
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections?.()})
  const dir=join(await temp(t,'humanoit-mcp-tripo-'),'settings')
  const {mkdir}=await import('node:fs/promises')
  await mkdir(dir,{recursive:true})
  const file=join(dir,'tripo-mcp.json')
  const sign=async(tokens,extra={})=>writeFile(file,JSON.stringify({client:{client_id:'synthetic-client',redirect_uris:['http://127.0.0.1:1/callback']},
    tokens:{token_type:'Bearer',expires_in:3600,...tokens},...extra}))
  return {state,dir,file,sign,url:'http://127.0.0.1:'+server.address().port+'/mcp',read:async()=>JSON.parse(await readFile(file,'utf8'))}
}
const taskId='11111111-1111-4111-8111-111111111111',modelId='22222222-2222-4222-8222-222222222222',nextId='33333333-3333-4333-8333-333333333333'

test('an expired Tripo sign-in is renewed and the new tokens are saved',async t=>{
  const tripo=await tripoStandIn(t,{tripo_get_model_task:()=>({task:{task_id:taskId,status:'success',model_ids:[modelId],task_type:'rig_model'}})})
  // Saved before renewals were timed: the server refuses the old access token.
  await tripo.sign({access_token:'access-0',refresh_token:'refresh-1'})
  const info=await tripoTask({task:taskId,dir:tripo.dir,url:tripo.url})
  assert.deepEqual([info.state,info.models],['done',[modelId]])
  assert.equal(tripo.state.refreshes,1)
  let saved=await tripo.read()
  assert.deepEqual([saved.tokens.access_token,saved.tokens.refresh_token],['access-2','refresh-2'])
  assert.ok(Number.isFinite(saved.savedAt))
  if(process.platform!=='win32')assert.equal((await stat(tripo.file)).mode&0o777,0o600)
  // A sign-in known to be past its lifetime is renewed before the request, once for overlapping calls.
  await tripo.sign({access_token:'access-2',refresh_token:'refresh-2'},{savedAt:Date.now()-7200000})
  tripo.state.unauthorized=0
  const both=await Promise.all([tripoTask({task:taskId,dir:tripo.dir,url:tripo.url}),tripoTask({task:'mcp-'+taskId,dir:tripo.dir,url:tripo.url})])
  assert.deepEqual(both.map(item=>item.state),['done','done'])
  assert.deepEqual([tripo.state.refreshes,tripo.state.unauthorized],[2,0])
  saved=await tripo.read()
  assert.deepEqual([saved.tokens.access_token,saved.tokens.refresh_token],['access-3','refresh-3'])
  // A current sign-in is used as it is.
  await tripoTask({task:taskId,dir:tripo.dir,url:tripo.url})
  assert.equal(tripo.state.refreshes,2)
})

test('a refused Tripo renewal keeps the saved sign-in and asks for a new one',async t=>{
  const tripo=await tripoStandIn(t,{tripo_get_model_task:()=>({task:{task_id:taskId,status:'success',model_ids:[modelId]}})})
  await tripo.sign({access_token:'access-0',refresh_token:'refresh-old'})
  const before=await readFile(tripo.file,'utf8')
  await assert.rejects(tripoTask({task:taskId,dir:tripo.dir,url:tripo.url}),error=>error instanceof McpError&&/Sign in again/.test(error.message))
  assert.equal(await readFile(tripo.file,'utf8'),before)
  assert.equal(mcpStatus(tripo.dir).tripoMcp,true)
  assert.equal(tripo.state.calls.length,0)
  // The same holds when the sign-in is known to be past its lifetime.
  await tripo.sign({access_token:'access-0',refresh_token:'refresh-old'},{savedAt:1})
  const expired=await readFile(tripo.file,'utf8')
  await assert.rejects(tripoTask({task:taskId,dir:tripo.dir,url:tripo.url}),/Sign in again/)
  assert.equal(await readFile(tripo.file,'utf8'),expired)
  // Another process renewed it meanwhile: the newer tokens on disk are used, not erased.
  await tripo.sign({access_token:'access-1',refresh_token:'refresh-1'})
  assert.equal((await tripoTask({task:taskId,dir:tripo.dir,url:tripo.url})).state,'done')
  assert.equal(tripo.state.refreshes,0)
})

test('Tripo model steps send one task each and a failure names its task',async t=>{
  const failed={task_id:taskId,status:'fail',task_type:'rig_model',model_ids:[],finish_time:'2026-12-21T09:09:52.755Z'}
  const tripo=await tripoStandIn(t,{
    tripo_remesh_model:()=>({task:{task_id:taskId,status:'submit'}}),
    tripo_smart_low_poly_model:()=>({task:{task_id:taskId,status:'submit'}}),
    tripo_rig_model:args=>args.source_model_id===nextId?{rejected:'Model is already rigged. See https://example.invalid/signed?Signature=secret'}:{task:{task_id:taskId,status:'submit'}},
    tripo_create_model_upload_grant:()=>({upload_grant:{object_key:'synthetic/key.obj',upload_url:'https://synthetic.s3.amazonaws.com/key?X-Amz-Signature=secret',required_headers:{'x-amz-meta-a':'b'}}}),
    tripo_import_model:()=>({task:{task_id:taskId,status:'submit'}}),
    tripo_get_model_task:()=>({task:failed}),
    tripo_get_model_asset:()=>({model:{model_id:modelId,source_task_type:'texture',image_url:'https://example.invalid/preview?Signature=secret'}})
  })
  await tripo.sign({access_token:'access-1',refresh_token:'refresh-1'},{savedAt:Date.now()})
  const on={dir:tripo.dir,url:tripo.url}
  // Only what made the model is kept from its record, never the signed preview link.
  assert.deepEqual(await tripoModel({model:modelId,...on}),{id:modelId,source:'texture'})
  tripo.state.calls.length=0
  assert.equal(await tripoRemesh({model:modelId,faceLimit:50000,quad:true,requestId:'remesh-1',...on}),'mcp-'+taskId)
  assert.equal(await tripoLowPoly({model:modelId,requestId:'low-1',...on}),'mcp-'+taskId)
  assert.equal(await tripoRig({model:modelId,spec:'mixamo',requestId:'rig-1',...on}),'mcp-'+taskId)
  const puts=[]
  const fetcher=async(link,init)=>{puts.push([new URL(link).hostname,init.method,init.headers,init.body.length]);return {ok:true,status:200}}
  assert.equal(await tripoImport({bytes:Buffer.from('v 0 0 0\n'),format:'obj',requestId:'import-1',fetcher,...on}),'mcp-'+taskId)
  assert.deepEqual(tripo.state.calls,[
    ['tripo_remesh_model',{idempotency_key:'remesh-1',source_model_id:modelId,face_limit:50000,quad:true}],
    ['tripo_smart_low_poly_model',{idempotency_key:'low-1',source_model_id:modelId,face_limit:10000,quad:false,do_bake:true}],
    ['tripo_rig_model',{idempotency_key:'rig-1',source_model_id:modelId,topology:'biped',spec:'mixamo'}],
    ['tripo_create_model_upload_grant',{format:'obj',size_bytes:8}],
    ['tripo_import_model',{idempotency_key:'import-1',resource_key:'synthetic/key.obj'}]])
  assert.deepEqual(puts,[['synthetic.s3.amazonaws.com','PUT',{'Content-Type':'application/octet-stream','x-amz-meta-a':'b'},8]])
  // Out-of-range requests never reach Tripo.
  const sent=tripo.state.calls.length
  await assert.rejects(tripoRemesh({model:modelId,faceLimit:88000,requestId:'x',...on}),/500 to 50,000/)
  await assert.rejects(tripoLowPoly({model:modelId,faceLimit:20000,quad:true,requestId:'x',...on}),/500 to 10,000/)
  await assert.rejects(tripoRig({model:'not-a-model',requestId:'x',...on}),/Invalid Tripo model/)
  await assert.rejects(tripoRig({model:modelId,topology:'tripod',requestId:'x',...on}),/topology/)
  await assert.rejects(tripoRig({model:modelId,requestId:' ',...on}),/request key/)
  await assert.rejects(tripoImport({bytes:Buffer.alloc(0),format:'obj',requestId:'x',...on}),/100 MB/)
  assert.equal(tripo.state.calls.length,sent)
  // A rejection carries Tripo's reason without its link.
  await assert.rejects(tripoRig({model:nextId,requestId:'rig-2',...on}),error=>
    /rejected the request: Model is already rigged\. See \[link\]\. Check/.test(error.message)&&!/secret|example/.test(error.message))
  // A failed task reports status, task, kind and end time, and says when Tripo gave no reason.
  const info=await tripoTask({task:taskId,...on})
  assert.deepEqual(info,{id:taskId,type:'rig_model',status:'fail',state:'failed',models:[],created:undefined,finished:failed.finish_time,detail:''})
  assert.equal(tripoFailure(info),'fail (task '+taskId+', rig_model, ended 2026-12-21T09:09:52.755Z; Tripo gave no reason)')
  assert.deepEqual(await tripoPoll({task:taskId,...on}),{failed:tripoFailure(info)})
  assert.equal(tripoFailure({id:taskId,status:'fail',detail:'mesh too dense'}),'fail (task '+taskId+'; mesh too dense)')
  assert.match(rigAdvice(488196),/488,196 faces/)
  assert.equal(rigAdvice(88000),'')
})

test('the Tripo command line submits only with consent and reports a failed step',async()=>{
  assert.deepEqual(parse(['rig',modelId,'--remesh','50000','--quad','--yes']),{command:'rig',target:modelId,options:{remesh:50000,quad:true,yes:true}})
  assert.throws(()=>parse(['rig',modelId,'--remesh','lots']),/whole number/)
  assert.throws(()=>parse(['rig',modelId,'--force']),/Unknown option/)
  assert.equal(objFaces('f 1 2 3\nv 0 0 0\nf 1 2 3 4\nvf 1\nf 3 2 1\n'),3)
  assert.equal(requestKey(['rig',modelId]),requestKey(['rig',modelId]))
  assert.notEqual(requestKey(['rig',modelId]),requestKey(['rig',nextId]))
  const calls=[],lines=[]
  const states=new Map()
  let source='import_model'
  const api={
    tripoModel:async()=>({id:modelId,source}),
    tripoRemesh:async args=>{calls.push(['remesh',args.model,args.faceLimit,args.quad]);states.set('remesh',{id:taskId,status:'success',state:'done',models:[nextId]});return 'mcp-'+taskId},
    tripoRig:async args=>{calls.push(['rig',args.model,args.topology]);return 'mcp-'+nextId},
    tripoTask:async({task})=>task==='mcp-'+taskId?states.get('remesh'):
      {id:nextId,type:'rig_model',status:'fail',state:'failed',models:[],finished:'2026-12-21T09:09:52.755Z',detail:''}
  }
  const options={log:line=>lines.push(line),api,pause:async()=>{}}
  // No consent: the plan is printed and nothing is submitted.
  await run(['rig',modelId,'--remesh','50000'],options)
  assert.deepEqual(calls,[])
  assert.match(lines.join('\n'),/may use credits[\s\S]*remesh[\s\S]*rig the remeshed model[\s\S]*Nothing was sent/)
  lines.length=0
  await run(['rig',modelId],options)
  assert.match(lines.join('\n'),/No reduction requested/)
  // With consent the remesh result is what gets rigged, and the failure names the rig task.
  await assert.rejects(run(['rig',modelId,'--remesh','50000','--yes'],options),error=>error instanceof McpError&&
    error.message.includes('fail (task '+nextId+', rig_model, ended 2026-12-21T09:09:52.755Z; Tripo gave no reason)'))
  assert.deepEqual(calls,[['remesh',modelId,50000,undefined],['rig',nextId,'biped']])
  // A plan refuses what Tripo would refuse, and a textured model is never sent to remesh.
  calls.length=0
  await assert.rejects(run(['remesh',modelId,'--faces','90000'],options),/500 to 50,000/)
  await assert.rejects(run(['rig',modelId,'--topology','robot'],options),/Unknown Tripo rig topology/)
  await assert.rejects(run(['import','model.blend'],options),/GLB, FBX, OBJ or STL/)
  source='texture'
  lines.length=0
  await run(['remesh',modelId,'--faces','50000'],options)
  assert.match(lines.join('\n'),/textured[\s\S]*low-poly/)
  await assert.rejects(run(['rig',modelId,'--remesh','50000','--yes'],options),/textured[\s\S]*Nothing was sent/)
  assert.deepEqual(calls,[])
  lines.length=0
  assert.equal((await run(['status',nextId],options)).state,'failed')
  assert.match(lines[0],/^Tripo task fail \(task /)
})
