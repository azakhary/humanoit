import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {strToU8,zipSync} from 'fflate'
import {capabilities,companionServer} from '../../companion/main.mjs'
import {pairing} from '../../companion/pairing.mjs'
import {companionProjects,projectsRoute} from '../../src/platform/web/companion-projects.js'
import {createProjectStore} from '../../src/platform/web/project-store.js'
import {digitLibrary} from '../../src/platform/digit-library.js'
import {captureHands,validateHands} from '../../src/extremities/hand-presets.js'
import {library as browserStore} from '../platform/digit-store.mjs'

const editor='https://editor.test'
// A fixed date keeps two archives of the same project identical on a slow machine.
const bundle=name=>zipSync({'project.json':strToU8(JSON.stringify({preset:'asian',name}))},{mtime:'2026-01-01'})

async function start(t,serve=true){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-projects-')),folder=join(dir,'Shared')
  const saved={...process.env}
  process.env.HUMANOIT_HOME=join(dir,'Home')
  if(serve)process.env.HUMANOIT_PROJECTS=folder
  else delete process.env.HUMANOIT_PROJECTS
  const grants=pairing(),server=companionServer({origins:[editor],port:0,grants})
  t.after(async()=>{
    server.close()
    server.closeAllConnections()
    for(const key of ['HUMANOIT_HOME','HUMANOIT_PROJECTS']){
      if(saved[key]===undefined)delete process.env[key]
      else process.env[key]=saved[key]
    }
    await rm(dir,{recursive:true,force:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const id=(await capabilities('connection')).connection.projects
  const authorization='Bearer '+grants.approve(grants.begin(editor,false,id))
  const send=(path,{headers,...options}={})=>fetch(base+path,{...options,headers:{origin:editor,authorization,...headers}})
  return {dir,folder,base,send,grants}
}
const status=async send=>(await (await send('/v1/status?feature=connection')).json()).capabilities.connection

test('Companion exposes no project route until a folder is configured',async t=>{
  const {send,base}=await start(t,false)
  assert.deepEqual(await status(send),{available:true,motion:1})
  assert.equal((await capabilities('connection')).connection.projects,undefined)
  for(const path of [projectsRoute,projectsRoute+'?file=Arpi.humanoit',projectsRoute+'/hairstyles',projectsRoute+'/library?kind=hand'])
    assert.equal((await send(path,{headers:{'x-humanoit':'projects'}})).status,404)
  const page=await (await fetch(base+'/connect?origin='+encodeURIComponent(editor)+'&nonce='+crypto.randomUUID())).text()
  assert.doesNotMatch(page,/Projects folder/)
})

test('a configured folder is available to approved editors alone, without its path',async t=>{
  const {dir,folder,send,base}=await start(t)
  const connection=await status(send)
  assert.match(connection.projects,/^companion-[a-f0-9]{16}$/)
  assert(!JSON.stringify(connection).includes(dir))
  const headers={'x-humanoit':'projects'}
  assert.equal((await send(projectsRoute,{headers:{...headers,authorization:''}})).status,401)
  assert.equal((await send(projectsRoute,{headers:{...headers,origin:'https://other.test'}})).status,403)
  assert.equal((await send(projectsRoute)).status,403)
  assert.equal((await send(projectsRoute,{method:'DELETE',headers})).status,405)
  await mkdir(folder)
  await writeFile(join(dir,'Secret.humanoit'),bundle('secret'))
  for(const file of ['../Secret.humanoit','/etc/passwd','.hidden.humanoit','Notes.txt'])
    assert.equal((await send(projectsRoute+'?file='+encodeURIComponent(file),{headers})).status,400)
  for(const path of [projectsRoute+'/..',projectsRoute+'/other',projectsRoute+'x'])
    assert.equal((await send(path,{headers})).status,404)
  const page=await (await fetch(base+'/connect?origin='+encodeURIComponent(editor)+'&nonce='+crypto.randomUUID())).text()
  assert.match(page,/read and save projects and exports in the Projects folder/)
  assert(!page.includes(dir))
})

test('older approvals keep project access but cannot read or change presets without a new approval',async t=>{
  const {grants,base,send,folder}=await start(t)
  const route=projectsRoute+'/library?kind=hand'
  const headers={'x-humanoit':'projects','content-type':'application/octet-stream'}
  for(const prior of [undefined,'companion-1111111111111111']){
    const authorization='Bearer '+grants.approve(grants.begin(editor,false,prior))
    const request=(path,options)=>send(path,{...options,headers:{...headers,authorization}})
    assert.equal((await status(request)).library,'approval')
    assert.equal((await request(projectsRoute)).status,200)
    assert.equal((await request(route)).status,403)
    assert.equal((await request(route+'&id='+crypto.randomUUID()+'&remove=1',{method:'POST'})).status,403)
  }
  assert.deepEqual(await readdir(folder),[])
  const page=await (await fetch(base+'/connect?origin='+encodeURIComponent(editor)+'&nonce='+crypto.randomUUID())).text()
  assert.match(page,/rename and delete the hand and foot presets/)
  const challenge=page.match(/'X-Humanoit-Approval':'([\w-]+)'/)[1]
  const approval=await fetch(base+'/v1/approve',{method:'POST',headers:{origin:base,'x-humanoit-approval':challenge}})
  const authorization='Bearer '+(await approval.json()).token
  const request=path=>send(path,{headers:{...headers,authorization}})
  assert.equal((await status(request)).library,1)
  assert.equal((await request(route)).status,200)
})

test('an approval for hand and foot presets never opens outfits',async t=>{
  const {send,folder}=await start(t)
  await mkdir(folder)
  assert.equal((await status(send)).library,1)
  const headers={'x-humanoit':'projects','content-type':'application/octet-stream'}
  const route=projectsRoute+'/library',data='?kind=outfit&data=1&id='+crypto.randomUUID()
  for(const query of [data,'?kind=outfit','?a=?&kind=outfit','?kind=outfit&kind=hand','?kind=hair','']){
    assert.equal((await send(route+query,{headers})).status,403,query)
    assert.equal((await send(route+query,{method:'POST',headers,body:bundle('one')})).status,403,query)
  }
  assert.deepEqual(await readdir(folder),[])
  for(const kind of ['hand','foot'])assert.equal((await send(route+'?kind='+kind,{headers})).status,200)
})

test('remembered connections retain only the approved preset scope through restart and session conversion',async t=>{
  const {dir}=await start(t)
  const file=join(dir,'grants.json'),first=pairing(file),folder='companion-2222222222222222'
  const old=first.approve(first.begin(editor,true))
  const next=first.approve(first.begin(editor,true,folder))
  const restored=pairing(file)
  for(const token of [old,next]){
    assert.equal(restored.authenticate(editor,'Bearer '+token),token)
    assert.equal(restored.permitsLibrary(token,folder),token===next)
    assert.equal(restored.permitsLibrary(token,'companion-3333333333333333'),false)
    restored.sessionOnly(token)
    assert.equal(restored.permitsLibrary(token,folder),token===next)
    assert.equal(pairing(file).authenticate(editor,'Bearer '+token),undefined)
    restored.disconnect(token)
    assert.equal(restored.permitsLibrary(token,folder),false)
  }
})

test('the project store saves, reopens and exports through Companion without a picker',async t=>{
  const {folder,send}=await start(t)
  const id=(await status(send)).projects
  const files=companionProjects(id,send),entry={id,projects:{name:'Companion Projects'},files}
  let online=true
  const store=await createProjectStore({remote:()=>online?entry:null,notify(){},
    storage:async()=>undefined,pick:()=>assert.fail('opened a folder picker')})
  assert.deepEqual([store.connected,store.source,store.id,store.sessionOnly],[true,'companion',id,false])
  assert.equal(await store.authorize(),true)
  assert.deepEqual(await store.list(),[])
  assert.deepEqual(await store.listHairstyles(),[])
  const saved=await store.save('Arpi.humanoit',bundle('first'),null,id)
  const opened=await store.read('Arpi.humanoit')
  assert.equal(opened.version,saved.version)
  assert.deepEqual(opened.bytes,bundle('first'))
  await assert.rejects(store.save('Arpi.humanoit',bundle('other'),null,id),{status:409})
  await store.save('Arpi.humanoit',bundle('second'),opened.version,id)
  await assert.rejects(store.save('Arpi.humanoit',bundle('stale'),opened.version,id),{status:409})
  assert.deepEqual(new Uint8Array(await readFile(join(folder,'Arpi.humanoit'))),bundle('second'))
  assert.deepEqual((await store.list()).map(row=>row.file),['Arpi.humanoit'])
  await mkdir(join(folder,'Hairstyles'))
  const hair=zipSync({'style.json':strToU8('{}')})
  await writeFile(join(folder,'Hairstyles','Bob.hair'),hair)
  const [style]=await store.listHairstyles()
  assert.equal(style.folderId,id)
  assert.deepEqual(await store.readHairstyle(style),hair)
  assert.deepEqual((await readdir(folder)).sort(),['Arpi.humanoit','Hairstyles'])
  online=false
  assert.deepEqual([store.connected,store.source,store.id],[false,null,undefined])
  assert.deepEqual(await store.list(),[])
  await assert.rejects(store.read('Arpi.humanoit',id),{status:409})
})

test('a preset saved through Companion is listed by a second browser',async t=>{
  const {folder,send}=await start(t)
  await mkdir(folder)
  const connection=await status(send),id=connection.projects
  assert.equal(connection.library,1)
  const browser=browserStore(t)
  let drop=false
  const lossy=async(path,options)=>{
    const response=await send(path,options)
    if(drop&&options.method==='POST'){
      drop=false
      throw Error('Companion disconnected.')
    }
    return response
  }
  const open=async()=>{
    const files=companionProjects(id,lossy,()=>connection.library)
    const entry={id,projects:{name:'Companion Projects'},files}
    const store=await createProjectStore({remote:()=>entry,notify(){},
      ensure:async()=>true,storage:async()=>undefined})
    return digitLibrary('hand',validateHands,()=>store)
  }
  const first=await open(),identity=captureHands({digits:{fingerPlates:100}})
  drop=true
  const saved=await first.save('Arpi hands',identity,id)
  assert.equal(drop,false)
  assert.equal(browser.size,0)
  assert.deepEqual(await readdir(join(folder,'Library','hand')),[saved.id+'.json'])
  const second=await open()
  assert.deepEqual(await second.list(),[saved])
  await second.rename(saved.id,'Renamed',id)
  assert.equal((await first.list())[0].name,'Renamed')
  await first.remove(saved.id,id)
  assert.deepEqual(await second.list(),[])
})

test('a connected browser folder wins over the Companion folder',async()=>{
  const dir={name:'Mine',queryPermission:async()=>'granted',async *values(){}}
  const store=await createProjectStore({remote:()=>({id:'companion-0000000000000000',projects:{name:'Companion Projects'},files:{}}),
    notify(){},storage:async run=>run({get:()=>({projects:dir,id:'mine'})})})
  assert.deepEqual([store.source,store.id,store.projectsName],['browser','mine','Mine'])
  assert.deepEqual(await store.list(),[])
})
