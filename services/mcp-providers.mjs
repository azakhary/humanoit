// Optional MCP connections for image generation (Flow) and scans (Tripo).
// API keys stay the default. Nothing here runs unless the user selects MCP
// in Settings. The SDK and decoder load on first use so key-only installs
// never touch them.
import {execFile,spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {humanoitPaths} from './humanoit-home.mjs'

const tripoUrl='https://msapi.tripo3d.ai/mcp'
const meshopt='EXT_meshopt_compression'
const uuid=id=>typeof id==='string'&&/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
const settings=()=>humanoitPaths().settings
// flow-mcp is installed by the user. Its README keeps it out of ~/Documents.
const flowEntry=()=>process.env.HUMANOIT_FLOW_MCP||join(homedir(),'flow-mcp','dist','index.js')
const tokenFile=dir=>join(dir,'tripo-mcp.json')
const flowMissing='Flow MCP is not installed. Install flow-mcp in your home folder and run its login once, or switch to the Gemini API key in Settings → Nano Banana.'
const tripoSignIn='Sign in to Tripo MCP in Settings → Tripo.'
const tripoRenew='Tripo MCP could not renew its sign-in. Try again, or choose Sign in again in Settings → Tripo.'
const tripoExpired='Tripo no longer accepts the saved sign-in. Choose Sign in again in Settings → Tripo.'

// Messages are written here and safe to show. Provider detail is added only
// after plain() removes links and trims it, so a signed URL never reaches the
// editor. Flow hints come from the local tool and tell the user what to fix.
export class McpError extends Error{
  constructor(message){super(message);this.name='McpError'}
}
const plain=text=>String(text??'').replace(/https?:\/\/\S+/g,'[link]').replace(/\s+/g,' ').trim().slice(0,240)

function saved(dir){
  try{
    const data=JSON.parse(readFileSync(tokenFile(dir),'utf8'))
    return data&&typeof data==='object'?data:{}
  }catch{return {}}
}
export function mcpStatus(dir=settings()){
  return {flowMcp:existsSync(flowEntry()),tripoMcp:!!saved(dir).tokens?.access_token}
}

// Newline-delimited JSON over the child's pipes. Avoids a spawn helper package.
function stdio(command,args){
  let child,buffer=''
  const transport={
    async start(){
      child=spawn(command,args,{stdio:['pipe','pipe','ignore'],windowsHide:true})
      await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail)})
      child.on('error',error=>transport.onerror?.(error))
      child.once('exit',()=>transport.onclose?.())
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',chunk=>{
        buffer+=chunk
        for(let end;(end=buffer.indexOf('\n'))>=0;){
          const line=buffer.slice(0,end).trim()
          buffer=buffer.slice(end+1)
          if(!line)continue
          let message
          try{message=JSON.parse(line)}catch{continue}
          transport.onmessage?.(message)
        }
      })
    },
    async send(message){child.stdin.write(JSON.stringify(message)+'\n')},
    async close(){child?.kill()}
  }
  return transport
}

async function session(transport,provider,run){
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js')
  const client=new Client({name:'humanoit',version:'1.0.0'},{capabilities:{}})
  try{
    try{await client.connect(transport)}
    catch(e){
      if(e instanceof McpError)throw e
      throw new McpError('Cannot reach '+provider+' MCP. Check the connection in Settings.')
    }
    return await run(async(name,args,signal)=>{
      let result
      try{result=await client.callTool({name,arguments:args},undefined,{signal,timeout:90000})}
      catch(e){
        if(e instanceof McpError)throw e
        signal?.throwIfAborted()
        throw new McpError('No usable reply from '+provider+' MCP. Check the previous job before trying again.')
      }
      const text=result.content?.find(part=>part.type==='text')?.text
      if(result.isError){
        const detail=plain(text)
        const error=new McpError(provider+' MCP rejected the request'+(detail?': '+detail.replace(/[.\s]+$/,''):'')+'. Check the job before trying again.')
        error.detail=detail
        throw error
      }
      try{return result.structuredContent??JSON.parse(text)}
      catch{throw new McpError('Unreadable reply from '+provider+' MCP.')}
    })
  }finally{await client.close().catch(()=>{})}
}

// Flow draws stills for 0 credits. max_credits 0 makes the tool skip anything
// Flow would charge for. Reference files exist only for the call.
export async function flowImage({images=[],prompt,aspectRatio='1:1',imageSize='1K',signal,submitted}){
  if(images.length>3)throw new McpError('Flow MCP accepts up to 3 reference images. Use fewer references or switch to the Gemini API key in Settings → Nano Banana.')
  const entry=flowEntry()
  if(!existsSync(entry))throw new McpError(flowMissing)
  const work=await mkdtemp(join(tmpdir(),'humanoit-flow-'))
  const made=[]
  try{
    const references=[]
    for(const [i,{mimeType,data}] of images.entries()){
      const path=join(work,'reference-'+(i+1)+'.'+(mimeType==='image/jpeg'?'jpg':mimeType.slice(6)))
      await writeFile(path,Buffer.from(data,'base64'),{mode:0o600})
      references.push(path)
    }
    return await session(stdio(process.execPath,[entry]),'Flow',async call=>{
      const hint=e=>{throw e.detail?new McpError('Flow MCP: '+e.detail):e}
      const state=await call('flow_status',{detailed:false},signal).catch(hint)
      if(!state.flow?.signedIn||!state.flow?.inProject)
        throw new McpError('Sign in to Google and open a Flow project in the Flow Chrome window, then try again.')
      submitted?.()
      const queued=await call('flow_generate',{project:'Humanoit',max_credits:0,scenes:[{
        prompt,type:'image',aspect_ratio:aspectRatio,max_credits:0,retries:0,
        download_quality:imageSize==='1K'?'original':'upscaled',
        ...(references.length?{reference_images:references}:{})
      }]},signal).catch(hint)
      const id=queued.jobs?.[0]?.id
      if(typeof id!=='string')throw new McpError('Flow MCP did not queue the image.')
      try{
        for(;;){
          signal?.throwIfAborted()
          const {finished,jobs}=await call('flow_wait',{job_ids:[id],timeout_seconds:30},signal).catch(hint)
          if(!finished)continue
          const job=jobs?.[0]
          made.push(...(job?.files??[]).filter(file=>typeof file==='string'))
          const file=made.find(name=>/\.(png|jpe?g|webp)$/i.test(name))
          if(!file)throw new McpError('Flow returned no image. '+plain(job?.error||job?.note))
          const type=/\.png$/i.test(file)?'png':/\.webp$/i.test(file)?'webp':'jpeg'
          return {mimeType:'image/'+type,data:(await readFile(file)).toString('base64')}
        }
      }catch(e){
        if(signal?.aborted)await call('flow_cancel',{job_id:id}).catch(()=>{})
        throw e
      }
    })
  }finally{
    await rm(work,{recursive:true,force:true})
    for(const file of made)await rm(file,{force:true}).catch(()=>{})
  }
}

// Tokens stay in the private settings folder beside the API keys. A sign-in
// keeps its new client in memory and replaces the saved one only on success.
// A session renews the saved sign-in and writes the new tokens back. A refused
// renewal never erases the file: the user signs in again and replaces it.
function tripoAuth(dir,{redirectUrl,open}={}){
  const file=tokenFile(dir)
  let data=open?{}:saved(dir)
  let used
  const rejected=new Set()
  const state=randomBytes(16).toString('hex')
  // Another session or process may have renewed the sign-in since this one
  // started. Tripo replaces the refresh token on use, so always read the file.
  function current(){
    if(open)return data
    const disk=saved(dir)
    const client=disk.client?.client_id===data.client?.client_id?data.client:disk.client
    data={...data,client:client??data.client,tokens:disk.tokens}
    return data
  }
  async function store(){
    await mkdir(dir,{recursive:true,mode:0o700})
    const tmp=file+'.'+randomBytes(6).toString('hex')+'.tmp'
    try{
      await writeFile(tmp,JSON.stringify({client:data.client,tokens:data.tokens,savedAt:Date.now()}),{flag:'wx',mode:0o600})
      await rename(tmp,file)
    }finally{await rm(tmp,{force:true})}
  }
  // Without a redirect address the SDK treats the client as non-interactive
  // and never uses the refresh token. A session reuses the registered address.
  const redirect=()=>redirectUrl??data.client?.redirect_uris?.[0]??'http://127.0.0.1/callback'
  return {
    expected:state,
    get redirectUrl(){return redirect()},
    get clientMetadata(){
      return {client_name:'Humanoit Companion',redirect_uris:[redirect()],
        grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'}
    },
    state:()=>state,
    clientInformation:()=>current().client,
    saveClientInformation(client){data.client=client},
    tokens(){
      const {tokens}=current()
      used=tokens?.refresh_token
      return tokens&&!rejected.has(used)?tokens:undefined
    },
    async saveTokens(tokens){
      // Signing out during a request must not bring the sign-in back.
      if(!open&&!saved(dir).tokens)throw new McpError(tripoSignIn)
      data.tokens=tokens
      await store()
    },
    async redirectToAuthorization(url){
      if(!open)throw new McpError(rejected.size?tripoExpired:tripoRenew)
      await open(url)
    },
    saveCodeVerifier(verifier){data.verifier=verifier},
    codeVerifier:()=>data.verifier,
    // Tripo refused the token this session presented. Skip it for the rest of
    // the session and leave the file alone: it may already hold a newer one.
    invalidateCredentials(scope){
      if(!open&&used&&['all','tokens','client'].includes(scope))rejected.add(used)
    }
  }
}

function openBrowser(url){
  if(url.protocol!=='https:')throw new McpError('Tripo returned an unusable sign-in link.')
  const [command,args]=process.platform==='darwin'?['open',[url.href]]:
    process.platform==='win32'?['rundll32',['url.dll,FileProtocolHandler',url.href]]:['xdg-open',[url.href]]
  return new Promise((ok,fail)=>execFile(command,args,error=>error?fail(new McpError('Could not open your browser for Tripo sign-in.')):ok()))
}

// The user approves access in their own browser. Humanoit only receives the
// loopback redirect and never sees the Tripo password.
export async function tripoLogin(dir=settings(),{open=openBrowser,timeout=300000,url=tripoUrl}={}){
  const {auth}=await import('@modelcontextprotocol/sdk/client/auth.js')
  const server=createServer()
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
  try{
    const provider=tripoAuth(dir,{redirectUrl:'http://127.0.0.1:'+server.address().port+'/callback',open})
    const code=new Promise((ok,fail)=>{
      const timer=setTimeout(()=>fail(new McpError('Tripo sign-in timed out. Try again.')),timeout)
      server.on('request',(req,res)=>{
        const url=new URL(req.url,'http://127.0.0.1')
        if(url.pathname!=='/callback')return res.writeHead(404).end()
        const value=url.searchParams.get('state')===provider.expected&&url.searchParams.get('code')
        res.writeHead(value?200:400,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'})
        res.end(value?'Tripo is connected. Close this tab and return to Humanoit.':'Tripo sign-in was not completed. Return to Humanoit and try again.')
        clearTimeout(timer)
        if(value)ok(value)
        else fail(new McpError('Tripo sign-in was not completed.'))
      })
    })
    code.catch(()=>{})
    try{
      if(await auth(provider,{serverUrl:url})!=='AUTHORIZED')
        await auth(provider,{serverUrl:url,authorizationCode:await code})
    }catch(e){
      if(e instanceof McpError)throw e
      throw new McpError('Tripo sign-in failed. Try again.')
    }
    return mcpStatus(dir)
  }finally{
    server.close()
    server.closeAllConnections?.()
  }
}
export async function tripoLogout(dir=settings()){
  await rm(tokenFile(dir),{force:true})
  return mcpStatus(dir)
}

// Polls overlap. Renew an expired sign-in once, in turn, before a session
// starts, so two sessions never present the same single-use refresh token.
let renewal=Promise.resolve()
function renewed(dir,url){
  const run=renewal.then(async()=>{
    const {tokens,savedAt}=saved(dir)
    if(!tokens?.refresh_token||!(savedAt+tokens.expires_in*1000-60000<Date.now()))return
    const {auth}=await import('@modelcontextprotocol/sdk/client/auth.js')
    try{await auth(tripoAuth(dir),{serverUrl:url})}
    catch(e){throw e instanceof McpError?e:new McpError(tripoRenew)}
  })
  renewal=run.catch(()=>{})
  return run
}
async function tripoSession(dir,run,url=tripoUrl){
  if(!mcpStatus(dir).tripoMcp)throw new McpError(tripoSignIn)
  await renewed(dir,url)
  const {StreamableHTTPClientTransport}=await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
  return session(new StreamableHTTPClientTransport(new URL(url),{authProvider:tripoAuth(dir)}),'Tripo',run)
}

// One signed PUT. Returns the object key the next call refers to.
async function upload(call,tool,request,bytes,type,fetcher,signal){
  const grant=(await call(tool,request,signal)).upload_grant
  const url=URL.canParse(grant?.upload_url)&&new URL(grant.upload_url)
  if(!url||url.protocol!=='https:'||!/\.(amazonaws\.com|tripo3d\.ai|tripo3d\.com)$/.test(url.hostname)||typeof grant.object_key!=='string')
    throw new McpError('Tripo MCP returned an unusable upload grant.')
  const headers={...(type?{'Content-Type':type}:{}),
    ...Object.fromEntries(Object.entries(grant.required_headers??{}).filter(([name])=>name.toLowerCase()!=='content-length'))}
  let put
  try{put=await fetcher(url.href,{method:'PUT',headers,body:bytes,signal,redirect:'error'})}
  catch{throw new McpError('Tripo upload failed. Check your connection and try again.')}
  if(!put.ok)throw new McpError('Tripo upload failed (HTTP '+put.status+').')
  return grant.object_key
}

// Tripo reports a failed task as a bare status. Show everything it did return:
// status, task, kind, end time and any reason field, so a failure can be traced.
const ended=job=>job?.status==='success'?'done':/^(fail|expire|cancel|ban)/.test(job?.status)?'failed':''
const reasons=['error','error_code','error_message','error_msg','message','reason','fail_reason','failure_reason','status_message','detail']
function taskInfo(job){
  const text=value=>typeof value==='string'?plain(value).slice(0,60):undefined
  return {id:uuid(job?.task_id)?job.task_id:undefined,type:text(job?.task_type),status:text(job?.status)||'unknown',state:ended(job)||'running',
    models:(job?.model_ids??[]).filter(uuid),created:text(job?.create_time),finished:text(job?.finish_time),
    detail:plain(reasons.map(name=>job?.[name]).filter(value=>['string','number'].includes(typeof value)&&value!=='').join(' · '))}
}
export function tripoFailure({id,type,status,finished,detail}){
  return status+' (task '+(id||'unknown')+(type?', '+type:'')+(finished?', ended '+finished:'')+'; '+(detail||'Tripo gave no reason')+')'
}

// Translate the OpenAPI request body. Seeds, texture alignment and UV export
// have no MCP equivalent and are left to the Tripo defaults.
export function tripoArguments(body){
  const smart=/^(P\d|Nexus)/i.test(body.model)
  const args={family:smart?'smart_mesh':'hd',model_version:body.model.replace(/^P(\d)-(\d+)$/,'Nexus-v$1.0-$2'),texture:!!body.texture}
  if(Number.isInteger(body.face_limit))args.face_limit=body.face_limit
  if(!smart&&body.geometry_quality)args.geometry_quality=body.geometry_quality
  if(typeof body.quad==='boolean')args.quad=body.quad
  if(body.texture){
    if(body.texture_quality)args.texture_quality=body.texture_quality
    if(typeof body.pbr==='boolean')args.pbr=body.pbr
  }
  return args
}

// files: [{view,mimeType,data}] with view front, left, back or right.
// Returns the Studio task ID prefixed with mcp- so a poll finds the right account.
export async function tripoSubmit({files,body,requestId,signal,submitted,fetcher=fetch,dir=settings(),url}){
  return tripoSession(dir,async call=>{
    const keys={}
    for(const {view,mimeType,data} of files){
      const bytes=Buffer.from(data,'base64')
      keys[view]=await upload(call,'tripo_create_image_upload_grant',{content_type:mimeType,size_bytes:bytes.length},bytes,'',fetcher,signal)
    }
    const multi=files.length>1
    const args={idempotency_key:requestId,...tripoArguments(body),...(multi?keys:{image_key:keys.front})}
    // Once sent, a disconnect cannot cancel the task. Read its ID regardless.
    submitted?.()
    const reply=await call(multi?'tripo_multiview_to_model':'tripo_image_to_model',args,AbortSignal.timeout(90000))
    const id=(reply.task??reply).task_id
    if(!uuid(id))throw new McpError('Missing Tripo task ID. Check the job in Tripo Studio before trying again.')
    return 'mcp-'+id
  },url)
}

// Resolves to {progress}, {failed} or the GLB bytes.
export async function tripoPoll({task,signal,fetcher=fetch,limit=256e6,dir=settings(),url:server}){
  if(!uuid(task))throw new McpError('Invalid Tripo task.')
  return tripoSession(dir,async call=>{
    const read=async id=>{const reply=await call('tripo_get_model_task',{task_id:id},signal);return reply.task??reply}
    const job=await read(task)
    if(ended(job)==='failed')return {failed:tripoFailure(taskInfo(job))}
    if(!ended(job)){
      const {task:detail}=await call('tripo_get_model_task_progress',{task_id:task},signal).catch(()=>({}))
      const progress=Number(detail?.progress)
      return {progress:Number.isFinite(progress)?Math.max(0,Math.min(98,progress)):0}
    }
    const model=job.model_ids?.[0]
    if(!uuid(model))throw new McpError('Tripo finished without a model. Check the task in Tripo Studio.')
    // Studio delivers models through an export. The key makes repeat polls
    // reuse one export instead of creating another.
    const started=await call('tripo_export_model',{idempotency_key:'humanoit-glb-'+task,source_model_id:model,format:'glb'},signal)
    let output=started.task??started
    if(!ended(output)&&uuid(output.task_id))output=await read(output.task_id)
    if(ended(output)==='failed')return {failed:'export '+tripoFailure(taskInfo(output))}
    if(!ended(output)||!uuid(output.export_id))return {progress:99}
    const link=(await call('tripo_get_model_export',{export_id:output.export_id},signal)).export?.download_url
    const url=URL.canParse(link)&&new URL(link)
    if(!url||url.protocol!=='https:'||url.username||url.password||url.port||!/\.tripo3d\.(ai|com)$/.test(url.hostname))
      throw new McpError('Invalid Tripo download host. The scan finished and the task is saved.')
    let response
    try{response=await fetcher(url.href,{signal,redirect:'error'})}
    catch{throw new McpError('Tripo completed the scan but its download failed. Resume the saved job.')}
    if(!response.ok)throw new McpError('Tripo completed the scan but its download failed (HTTP '+response.status+'). Resume the saved job.')
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>limit)throw new McpError('Tripo response is too large.')
      chunks.push(chunk)
    }
    return plainGlb(Buffer.concat(chunks),limit)
  },server)
}

// Model steps for a character that already exists: import, reduce, rig. Each
// call submits one Tripo task and may use credits, so nothing here chains them.
// The caller decides each step and passes one stable requestId per intent, so a
// repeated call returns the first task instead of starting a second one.
async function start(tool,args,{requestId,submitted,dir=settings(),url}){
  if(typeof requestId!=='string'||!/^\S(.{0,126}\S)?$/.test(requestId))throw new McpError('Invalid Tripo request key.')
  return tripoSession(dir,async call=>{
    // Once sent, a disconnect cannot cancel the task. Read its ID regardless.
    submitted?.()
    const reply=await call(tool,{idempotency_key:requestId,...args},AbortSignal.timeout(90000))
    const id=(reply.task??reply).task_id
    if(!uuid(id))throw new McpError('Missing Tripo task ID. Check the job in Tripo Studio before trying again.')
    return 'mcp-'+id
  },url)
}
const owned=model=>{if(!uuid(model))throw new McpError('Invalid Tripo model.');return model}
const faces=(value,max,name)=>{
  if(!Number.isInteger(value)||value<500||value>max)throw new McpError('Tripo '+name+' accepts 500 to '+max.toLocaleString('en-US')+' faces.')
  return value
}

// Rigging failed three times on a 488,196-face character and worked on the
// same character after a remesh to about 88,000 faces. Treat it as a guide.
export const rigFaceGuide=100000
export function rigAdvice(count){
  return Number.isFinite(count)&&count>rigFaceGuide?'This model has '+count.toLocaleString('en-US')+' faces. Tripo rigging has failed at about 488,000 faces '+
    'and worked at about 88,000. Reduce it first: remesh an untextured model, or use smart low-poly on a textured one.':''
}

const topologies=['biped','quadruped','hexapod','octopod','avian','serpentine','aquatic','others']
const specs=['tripo','mixamo','actorcore','unity','unreal','vrm']
// What a step sends, checked without contacting Tripo. A plan can call this
// to refuse a bad request before anyone agrees to submit it.
export function tripoStep(step,{model,faceLimit,quad=false,bake=true,topology='biped',spec}){
  if(step==='remesh')return {source_model_id:owned(model),face_limit:faces(faceLimit,50000,'remesh'),quad:!!quad}
  if(step==='low-poly')return {source_model_id:owned(model),face_limit:faces(faceLimit??10000,quad?10000:20000,'smart low-poly'),quad:!!quad,do_bake:!!bake}
  if(step!=='rig')throw new McpError('Unknown Tripo step.')
  if(!topologies.includes(topology))throw new McpError('Unknown Tripo rig topology. Use one of: '+topologies.join(', ')+'.')
  if(spec!==undefined&&!specs.includes(spec))throw new McpError('Unknown Tripo rig target. Use one of: '+specs.join(', ')+'.')
  return {source_model_id:owned(model),topology,...(spec?{spec}:{})}
}
// Untextured, unsegmented, unrigged models only. Tripo rejects the rest.
export async function tripoRemesh({model,faceLimit,quad,...rest}){
  return start('tripo_remesh_model',tripoStep('remesh',{model,faceLimit,quad}),rest)
}
// The reduction Tripo offers for a textured model.
export async function tripoLowPoly({model,faceLimit,quad,bake,...rest}){
  return start('tripo_smart_low_poly_model',tripoStep('low-poly',{model,faceLimit,quad,bake}),rest)
}
export async function tripoRig({model,topology,spec,...rest}){
  return start('tripo_rig_model',tripoStep('rig',{model,topology,spec}),rest)
}
export const tripoFormats=['glb','fbx','obj','stl']
// A free read of what made a model. source is 'texture' for a textured one.
export async function tripoModel({model,signal,dir=settings(),url}){
  const id=owned(model)
  return tripoSession(dir,async call=>{
    const reply=await call('tripo_get_model_asset',{model_id:id},signal)
    const source=(reply.model??reply).source_task_type
    return {id,source:typeof source==='string'?source:''}
  },url)
}
export async function tripoImport({bytes,format,signal,fetcher=fetch,requestId,submitted,dir=settings(),url}){
  if(!tripoFormats.includes(format))throw new McpError('Tripo imports GLB, FBX, OBJ or STL.')
  if(!bytes?.length||bytes.length>104857600)throw new McpError('Tripo imports models up to 100 MB.')
  if(typeof requestId!=='string'||!/^\S(.{0,126}\S)?$/.test(requestId))throw new McpError('Invalid Tripo request key.')
  return tripoSession(dir,async call=>{
    const key=await upload(call,'tripo_create_model_upload_grant',{format,size_bytes:bytes.length},bytes,'application/octet-stream',fetcher,signal)
    submitted?.()
    const reply=await call('tripo_import_model',{idempotency_key:requestId,resource_key:key},AbortSignal.timeout(90000))
    const id=(reply.task??reply).task_id
    if(!uuid(id))throw new McpError('Missing Tripo task ID. Check the job in Tripo Studio before trying again.')
    return 'mcp-'+id
  },url)
}

// Reading a task is free. Resolves to {id,type,status,state,models,created,
// finished,detail,progress} with state running, done or failed.
export async function tripoTask({task,signal,dir=settings(),url}){
  const id=typeof task==='string'&&task.startsWith('mcp-')?task.slice(4):task
  if(!uuid(id))throw new McpError('Invalid Tripo task.')
  return tripoSession(dir,async call=>{
    const reply=await call('tripo_get_model_task',{task_id:id},signal)
    const info=taskInfo(reply.task??reply)
    if(info.state==='running'){
      const {task:detail}=await call('tripo_get_model_task_progress',{task_id:id},signal).catch(()=>({}))
      const progress=Number(detail?.progress)
      info.progress=Number.isFinite(progress)?Math.max(0,Math.min(99,progress)):0
    }
    return info
  },url)
}

// Studio exports compress geometry with meshopt. The editor reads ordinary
// GLB, so decode each view and drop the extension. Quantized values remain.
export async function plainGlb(bytes,limit=256e6){
  const bad=()=>new McpError('Expected a complete GLB from Tripo.')
  if(bytes.length<28||bytes.toString('latin1',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw bad()
  const jsonSize=bytes.readUInt32LE(12)
  if(bytes.readUInt32LE(16)!==0x4e4f534a||jsonSize+28>bytes.length)throw bad()
  let scene
  try{scene=JSON.parse(bytes.toString('utf8',20,20+jsonSize))}catch{throw bad()}
  if(!scene.extensionsUsed?.includes(meshopt))return bytes
  const start=jsonSize+28,length=bytes.readUInt32LE(start-8)
  if(bytes.readUInt32LE(start-4)!==0x004e4942||start+length>bytes.length)throw bad()
  const binary=bytes.subarray(start,start+length)
  const {MeshoptDecoder}=await import('meshoptimizer/meshopt_decoder.module.js')
  await MeshoptDecoder.ready
  const parts=[]
  let size=0
  for(const view of scene.bufferViews??[]){
    const packed=view.extensions?.[meshopt]
    const from=packed??view,offset=from.byteOffset??0
    if(from.buffer!==0||!Number.isSafeInteger(offset)||!Number.isSafeInteger(from.byteLength)||offset<0||offset+from.byteLength>length)throw bad()
    let data=binary.subarray(offset,offset+from.byteLength)
    if(packed){
      const {count,byteStride:stride}=packed
      if(!Number.isSafeInteger(count)||!Number.isSafeInteger(stride)||count<0||stride<1||stride>256||size+count*stride>limit)throw bad()
      const target=new Uint8Array(count*stride)
      try{MeshoptDecoder.decodeGltfBuffer(target,count,stride,data,packed.mode,packed.filter??'NONE')}catch{throw bad()}
      data=target
      delete view.extensions[meshopt]
      if(!Object.keys(view.extensions).length)delete view.extensions
    }
    view.buffer=0
    view.byteOffset=size
    view.byteLength=data.length
    const pad=(4-data.length%4)%4
    parts.push(data,new Uint8Array(pad))
    size+=data.length+pad
    if(size>limit)throw bad()
  }
  scene.buffers=[{byteLength:size}]
  for(const list of ['extensionsUsed','extensionsRequired']){
    scene[list]=scene[list]?.filter(name=>name!==meshopt)
    if(!scene[list]?.length)delete scene[list]
  }
  let json=Buffer.from(JSON.stringify(scene))
  json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,0x20)])
  const header=Buffer.alloc(20),chunk=Buffer.alloc(8)
  header.write('glTF',0,'latin1')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(28+json.length+size,8)
  header.writeUInt32LE(json.length,12)
  header.writeUInt32LE(0x4e4f534a,16)
  chunk.writeUInt32LE(size,0)
  chunk.writeUInt32LE(0x004e4942,4)
  return Buffer.concat([header,json,chunk,...parts])
}
