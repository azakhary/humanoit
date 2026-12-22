// Tripo MCP model steps from the command line: import, reduce, rig, status.
// Reading is free. A step that submits work prints its plan and stops unless
// --yes is given, because Tripo may charge credits for it.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {extname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {McpError,rigAdvice,tripoFailure,tripoFormats,tripoImport,tripoLowPoly,tripoModel,tripoRemesh,tripoRig,tripoStep,tripoTask} from '../services/mcp-providers.mjs'

const usage=`Usage:
  node scripts/tripo-mcp.mjs status <task-id>
  node scripts/tripo-mcp.mjs faces <model.obj>
  node scripts/tripo-mcp.mjs import <model.glb|fbx|obj|stl> --yes
  node scripts/tripo-mcp.mjs remesh <model-id> --faces <500-50000> [--quad] --yes
  node scripts/tripo-mcp.mjs low-poly <model-id> [--faces <500-20000>] [--quad] [--no-bake] --yes
  node scripts/tripo-mcp.mjs rig <model-id> [--remesh <500-50000>] [--quad] [--topology biped] [--spec tripo] --yes

Without --yes a step only prints what it would submit. remesh takes an untextured
model, low-poly a textured one. rig --remesh reduces first, then rigs the result.
A remesh of a textured model is refused before it is sent.
Repeating a command returns its first task. Add --new to submit it again.
--no-wait returns after submitting.`

export function parse(argv){
  const [command,target,...rest]=argv
  const options={}
  for(let i=0;i<rest.length;i++){
    const name=rest[i]
    if(['--yes','--quad','--no-bake','--no-wait','--new'].includes(name))options[name.slice(2)]=true
    else if(['--faces','--remesh','--topology','--spec'].includes(name)&&i+1<rest.length)options[name.slice(2)]=rest[++i]
    else throw new McpError('Unknown option '+name+'.')
  }
  for(const name of ['faces','remesh'])if(name in options){
    if(!/^\d+$/.test(options[name]))throw new McpError('--'+name+' takes a whole number of faces.')
    options[name]=Number(options[name])
  }
  return {command,target,options}
}

// Face records in an OBJ.
export function objFaces(text){
  let count=text.startsWith('f ')?1:0
  for(let at=0;(at=text.indexOf('\nf ',at))>=0;at+=3)count++
  return count
}

// One key per intent: the same command finds its task again and is not charged twice.
export function requestKey(parts,fresh){
  return 'humanoit-cli-'+createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0,32)+(fresh?'-'+Date.now().toString(36):'')
}

async function wait(task,log,read,pause){
  for(let shown;;){
    const info=await read({task})
    if(info.state==='failed')throw new McpError('Tripo task '+tripoFailure(info)+'. Nothing was produced. Check it in Tripo Studio before submitting again.')
    if(info.state==='done')return info
    const line=info.status+' '+(info.progress??0)+'%'
    if(line!==shown)log('  task '+info.id+': '+(shown=line))
    await pause()
  }
}

export async function run(argv,{log=console.log,api={tripoImport,tripoLowPoly,tripoModel,tripoRemesh,tripoRig,tripoTask},read=readFile,
    pause=()=>new Promise(done=>setTimeout(done,15000))}={}){
  const {command,target,options}=parse(argv)
  if(!command||command==='help'||command==='--help'){log(usage);return}
  if(!target)throw new McpError(usage)
  if(command==='status'){
    const info=await api.tripoTask({task:target})
    log(info.state==='failed'?'Tripo task '+tripoFailure(info):
      'Tripo task '+info.id+(info.type?' ('+info.type+')':'')+': '+info.status+(info.state==='running'?' '+info.progress+'%':'')+
      (info.models.length?' · model '+info.models.join(', '):''))
    return info
  }
  if(command==='faces'){
    const count=objFaces(await read(target,'utf8'))
    log(rigAdvice(count)||count.toLocaleString('en-US')+' faces. Tripo has rigged a model of about 88,000.')
    return count
  }
  const steps=[]
  if(command==='import'){
    const format=extname(target).slice(1).toLowerCase()
    if(!tripoFormats.includes(format))throw new McpError('Tripo imports GLB, FBX, OBJ or STL.')
    steps.push({name:'import '+target,go:async requestId=>api.tripoImport({bytes:await read(target),format,requestId}),key:['import',resolve(target)]})
  }else if(command==='remesh'){
    if(!('faces' in options))throw new McpError('remesh needs --faces.')
    tripoStep('remesh',{model:target,faceLimit:options.faces})
    steps.push({name:'remesh '+target+' to '+options.faces+' faces'+(options.quad?' (quads)':''),key:['remesh',target,options.faces,!!options.quad],
      go:requestId=>api.tripoRemesh({model:target,faceLimit:options.faces,quad:options.quad,requestId})})
  }else if(command==='low-poly'){
    const count=options.faces??10000
    tripoStep('low-poly',{model:target,faceLimit:count,quad:options.quad})
    steps.push({name:'smart low-poly '+target+' to '+count+' faces'+(options.quad?' (quads)':''),key:['low-poly',target,count,!!options.quad,!options['no-bake']],
      go:requestId=>api.tripoLowPoly({model:target,faceLimit:count,quad:options.quad,bake:!options['no-bake'],requestId})})
  }else if(command==='rig'){
    tripoStep('rig',{model:target,topology:options.topology,spec:options.spec})
    if('remesh' in options)tripoStep('remesh',{model:target,faceLimit:options.remesh})
    if('remesh' in options)steps.push({name:'remesh '+target+' to '+options.remesh+' faces'+(options.quad?' (quads)':''),key:['remesh',target,options.remesh,!!options.quad],
      go:requestId=>api.tripoRemesh({model:target,faceLimit:options.remesh,quad:options.quad,requestId})})
    const topology=options.topology??'biped'
    steps.push({name:'rig '+('remesh' in options?'the remeshed model':target)+' ('+topology+(options.spec?', '+options.spec:'')+')',key:['rig',topology,options.spec??''],
      go:(requestId,model)=>api.tripoRig({model,topology,spec:options.spec,requestId})})
  }else throw new McpError(usage)
  // Tripo remeshes untextured models only. Asking what made the model is free.
  const textured='This model is textured, and Tripo remeshes untextured models only.'
  const instead=' Reduce it with: node scripts/tripo-mcp.mjs low-poly '+target
  let warning=''
  if(command==='remesh'||'remesh' in options){
    try{if((await api.tripoModel({model:target})).source==='texture')warning=textured}
    catch(error){
      if(options.yes||error?.name!=='McpError')throw error
      warning='Could not check whether this model is textured: '+error.message
    }
    if(options.yes&&warning)throw new McpError(warning+' Nothing was sent.'+instead)
  }
  if(!options.yes){
    log('This would submit to your Tripo Studio account and may use credits:')
    for(const step of steps)log('  - '+step.name)
    if(warning)log(warning+(warning===textured?' With --yes this command stops here.'+instead:''))
    if(command==='rig'&&!('remesh' in options))log('No reduction requested. Tripo rigging has failed on a model of about 488,000 faces. '+
      'Use --remesh for an untextured model, or run low-poly first for a textured one.')
    log('Nothing was sent. Add --yes to submit.')
    return
  }
  let model=target,info
  for(const step of steps){
    const task=await step.go(requestKey([...step.key,model],options.new),model)
    log('Submitted: '+step.name+' · task '+task.slice(4))
    if(options['no-wait']){log('Not waiting. Check it with: node scripts/tripo-mcp.mjs status '+task.slice(4));return {task}}
    info=await wait(task,log,api.tripoTask,pause)
    if(!info.models[0])throw new McpError('Tripo task '+info.id+' finished without a model. Check it in Tripo Studio.')
    model=info.models[0]
    log('Done: '+step.name+' · model '+model)
  }
  return info
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  run(process.argv.slice(2)).catch(error=>{
    console.error(error?.name==='McpError'?error.message:'Tripo MCP step failed. '+String(error?.message??error).slice(0,200))
    process.exitCode=1
  })
}
