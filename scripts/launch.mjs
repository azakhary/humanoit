// npm start: rebuild only what changed, then serve the Next.js pages from web/
// with the Rust backend in server/ behind them. Builds run in their own
// process, so their memory is returned before serving.
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,readdir,readFile,stat,writeFile} from 'node:fs/promises'
import {createServer} from 'node:net'
import {totalmem} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {humanoitPaths} from '../services/humanoit-home.mjs'
import {previewHome} from './start-editor.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const inputs=['src','public','services','companion','deploy','index.html','editor.html','vite.config.js','tsconfig.json','package-lock.json']
const pages=['web/app','web/components','web/hooks','web/lib','web/public','web/next.config.ts','web/package-lock.json','web/postcss.config.mjs','web/tsconfig.json']
const backend=['server/src','server/migrations','server/Cargo.toml','server/Cargo.lock']
const conversions=['scripts/character-runtime','scripts/server-data.mjs','services','src/character','src/portrait']
const assets=['CharacterRuntime','Materials','ProjectMigration','LegacyImports-v1'].map(name=>'PrivateAssets/'+name)
const enginePort=5850,companionPort=5868
export const heapMB=(total=totalmem())=>Math.round(Math.max(3072,Math.min(5120,total/1048576*.4)))

export async function fingerprint(base=root,list=inputs){
  const hash=createHash('sha256')
  async function visit(path){
    const info=await stat(join(base,path)).catch(()=>null)
    if(!info)return
    if(info.isDirectory()){
      for(const name of (await readdir(join(base,path))).sort())await visit(path+'/'+name)
    }else hash.update(path+'\0'+info.size+'\0'+info.mtimeMs+'\n')
  }
  for(const path of list)await visit(path)
  return hash.digest('hex')
}

export async function keepAlive(start,{name='editor',limit=5,quick=10000,wait=1000,now=Date.now,log=console.error}={}){
  for(let failures=0;;){
    const began=now(),code=await start()
    if(code===0||code==null)return 0
    failures=now()-began<quick?failures+1:1
    if(failures>=limit){log('The '+name+' stopped '+limit+' times in a row. See the messages above.');return code}
    log('The '+name+' stopped unexpectedly. Restarting…')
    await new Promise(resolve=>setTimeout(resolve,wait*failures))
  }
}

const children=new Set()
const run=(args,cwd=root,command=process.execPath,env={})=>new Promise(resolve=>{
  const child=spawn(command,args,{cwd,stdio:'inherit',
    env:{...process.env,HUMANOIT_ENGINE:'http://127.0.0.1:'+enginePort,NEXT_TELEMETRY_DISABLED:'1',...env}})
  children.add(child)
  child.on('error',()=>{children.delete(child);resolve(1)})
  child.on('exit',(code,signal)=>{
    children.delete(child)
    resolve(signal==='SIGTERM'||signal==='SIGINT'?null:code??1)
  })
})

// localhost can mean 127.0.0.1 or ::1, so another app on either one counts.
const bindable=(port,host)=>new Promise(resolve=>{
  const probe=createServer()
  probe.once('error',error=>resolve(['EADDRNOTAVAIL','EAFNOSUPPORT'].includes(error.code)))
  probe.listen(port,host,()=>probe.close(()=>resolve(true)))
})
export const portFree=async port=>await bindable(port,'127.0.0.1')&&await bindable(port,'::1')
export async function firstFree(start=3000,count=10,free=portFree){
  for(let port=start;port<start+count;port++)if(await free(port))return port
  throw Error('Ports '+start+' to '+(start+count-1)+' are all in use. Close another app or choose one with --port=N.')
}

// Returns null when stopped, a code when nothing can be opened, 0 otherwise.
export async function refresh({name,now,stamp,built,build,force=false,log=console}){
  const before=await readFile(stamp,'utf8').catch(()=>'')
  if(now===before&&built&&!force)return 0
  log.log('Building the '+name+'…')
  const code=await build()
  if(code===null)return null
  if(code===0)await writeFile(stamp,now)
  else if(built)log.error('The '+name+' build failed. Opening the previous version instead.')
  return built?0:code
}
const answers=url=>fetch(url,{method:'HEAD'}).then(r=>r.ok,()=>false)
const exists=path=>stat(join(root,path)).then(()=>true,()=>false)

// Returns the command to run, undefined to use Node.js, or null when stopped.
async function rustBackend(force){
  const binary='output/cargo/release/humanoit-server'+(process.platform==='win32'?'.exe':'')
  const server=await refresh({name:'backend',force,now:await fingerprint(root,backend),stamp:join(root,'output/server.stamp'),
    built:await exists(binary),build:()=>run(['build','--release','--locked','--quiet'],join(root,'server'),'cargo')})
  if(server!==0){
    if(server!==null)console.error('Could not build the backend. Install Rust from https://rustup.rs and start again.')
    return server===null?null:undefined
  }
  const home=previewHome()
  const data=await refresh({name:'character files',force,
    now:await fingerprint(root,conversions)+await fingerprint(home,assets),stamp:join(root,'output/server/stamp'),
    built:await exists('output/server/routes.json'),build:async()=>{
      await mkdir(join(root,'output/server'),{recursive:true})
      return run(['scripts/server-data.mjs','output/server'])
    }})
  if(data!==0)return data===null?null:undefined
  return [join(root,binary),'--port='+enginePort,'--site=output/web','--data=output/server',
    '--library='+join(home,'PrivateAssets/Library'),
    '--projects='+humanoitPaths().projects,
    '--database='+(process.env.HUMANOIT_DATABASE||join(humanoitPaths().projects,'humanoit.sqlite'))]
}

async function main(){
  const wanted=Number(process.argv.find(a=>/^--port=\d+$/.test(a))?.slice(7))
  if(wanted===enginePort)throw Error('Port '+enginePort+' is used by the backend. Choose another port.')
  if(wanted&&!await portFree(wanted))throw Error('Port '+wanted+' is in use. Choose another port.')
  if(!await portFree(enginePort))throw Error('Port '+enginePort+' is in use. Humanoit may already be running.')
  let stopping=false
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{
    stopping=true
    for(const child of children)child.kill(signal)
  })
  const force=process.argv.includes('--rebuild')
  const engine=await refresh({name:'editor',force,now:await fingerprint(),stamp:join(root,'output/web.stamp'),
    built:await exists('output/web/home-data.js'),
    build:()=>run(['--max-old-space-size='+heapMB(),'node_modules/vite/bin/vite.js','build','--mode','web','--outDir','output/web','--emptyOutDir','--logLevel','error'])})
  if(engine!==0)return engine??0
  const web=join(root,'web'),next='node_modules/next/dist/bin/next'
  if(!await exists('web/'+next))throw Error('Run npm ci --prefix web, then npm start.')
  const site=await refresh({name:'pages',force,now:await fingerprint(root,pages),stamp:join(root,'output/pages.stamp'),
    built:await exists('web/.next/BUILD_ID'),build:()=>run([next,'build'],web)})
  if(site!==0)return site??0
  const args=await rustBackend(force)
  if(args===null)return 0
  if(!args)console.warn('Using the Node.js server. Projects cannot be saved in the database until the Rust backend works.')
  const port=String(wanted||await firstFree())
  if(!wanted&&port!=='3000')console.log('Port 3000 is in use. Using '+port+' instead.')
  const serve=(start,options)=>keepAlive(async()=>{
    const code=stopping?0:await start()
    return stopping?0:code
  },options)
  // AI assistants, provider keys and native tools need Companion. The editor
  // works without it, so its failure never stops the pages. An installed
  // Companion that is already running keeps the port.
  if(!process.argv.includes('--no-companion')&&await portFree(companionPort))
    serve(()=>run(['companion/main.mjs']),{name:'Companion'})
  const codes=await Promise.race([
    serve(()=>args?run(args.slice(1),root,args[0]):run(['scripts/start-editor.mjs','--preview','--port='+enginePort])),
    serve(async()=>{
      // Pages proxy to the engine, so open them only once it answers.
      while(!stopping&&!await answers('http://127.0.0.1:'+enginePort+'/editor.html'))
        await new Promise(resolve=>setTimeout(resolve,200))
      if(stopping)return 0
      console.log('Humanoit is at http://localhost:'+port)
      return run([next,'start','-H','127.0.0.1','-p',port],web,process.execPath,{HUMANOIT_STORAGE:args?'sqlite':''})
    })
  ])
  stopping=true
  for(const child of children)child.kill()
  return codes
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.exitCode=await main().catch(error=>{console.error(error.message);return 1})
