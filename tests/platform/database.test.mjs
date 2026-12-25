import assert from 'node:assert/strict'
import test from 'node:test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {localDatabase,renamed} from '../../src/platform/web/database.js'
import {createProjectStore} from '../../src/platform/web/project-store.js'

const bundle=name=>zipSync({'project.json':strToU8(JSON.stringify({preset:'asian',name}))})
const nameOf=bytes=>JSON.parse(strFromU8(unzipSync(bytes)['project.json'])).name
// The same requests the Rust backend answers in server/src/app.rs.
function backend(t){
  const files=new Map(),trash=[],calls=[]
  let serial=0
  const row=(file,item)=>({file,name:file.replace(/\.humanoit$/,''),updated:1,size:item.bytes.length,version:item.version,hasThumbnail:true})
  const put=(file,bytes)=>{const item={bytes:new Uint8Array(bytes),version:'version-'+(++serial)};files.set(file,item);return row(file,item)}
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch=async(target,{method='GET',headers={},body,mode}={})=>{
    const url=new URL(target,'http://localhost:3000'),file=url.searchParams.get('file')
    calls.push(method+' '+url.pathname)
    assert.equal(mode,'same-origin')
    assert.equal(headers['X-Humanoit'],'projects')
    const fail=(status,error)=>Response.json({error},{status})
    if(url.pathname.endsWith('/info'))return Response.json({id:'sqlite-1'})
    if(url.pathname.endsWith('/restore')){
      const [name,item]=trash[url.searchParams.get('id')]
      files.set(name,item)
      return Response.json(row(name,item))
    }
    if(!file)return Response.json({projects:[...files].map(([name,item])=>row(name,item))})
    const item=files.get(file)
    if(method==='POST'){
      if(headers['X-Project-Version']?item?.version!==headers['X-Project-Version']:item)return fail(409,'Taken')
      return Response.json(put(file,body))
    }
    if(!item)return fail(404,'Project not found.')
    if(method==='DELETE'){files.delete(file);return Response.json({id:trash.push([file,item])-1})}
    if(method==='PATCH'){
      const to=url.searchParams.get('to')
      if(files.has(to))return fail(409,'Taken')
      files.delete(file);files.set(to,item)
      return Response.json(row(to,item))
    }
    return new Response(item.bytes,{headers:{'X-Project-Version':item.version,'X-Project-Updated':'1'}})
  }
  return {files,calls}
}
const announced=()=>'sqlite'
const memory=record=>async run=>run({get:()=>record.value,put:value=>{record.value=value},delete:()=>{record.value=undefined}})

test('the hosted editor never asks for a database',async t=>{
  const {calls}=backend(t)
  assert.equal(await localDatabase(()=>undefined),null)
  assert.deepEqual(calls,[])
})

test('projects save to the database before a folder is chosen',async t=>{
  backend(t)
  const store=await createProjectStore({storage:memory({}),fallback:await localDatabase(announced),notify(){}})
  assert.deepEqual([store.connected,store.managed,store.source],[true,true,'database'])
  await store.authorize()
  const saved=await store.save('Mara.humanoit',bundle('Mara'))
  const [row]=await store.list()
  assert.match(row.thumb,/file=Mara\.humanoit&thumbnail=1/)
  const {bytes,version}=await store.read('Mara.humanoit')
  assert.deepEqual([nameOf(bytes),version],['Mara',saved.version])
  await assert.rejects(store.save('Mara.humanoit',bundle('Other')),{status:409})
})

test('renaming updates the name inside the project and deleting can be undone',async t=>{
  const {files}=backend(t)
  const store=await createProjectStore({storage:memory({}),fallback:await localDatabase(announced),notify(){}})
  await store.save('A.humanoit',bundle('A'))
  await store.rename('A.humanoit','Mara',store.id)
  assert.equal(nameOf(files.get('Mara.humanoit').bytes),'Mara')
  await assert.rejects(store.rename('Mara.humanoit','a/b',store.id),/Use a name without/)
  const undo=await store.remove('Mara.humanoit',store.id)
  assert.equal(files.size,0)
  await undo()
  assert.deepEqual([...files.keys()],['Mara.humanoit'])
})

test('a remembered folder is never replaced by the database',async t=>{
  backend(t)
  const projects={name:'Work',queryPermission:async()=>'prompt'}
  const store=await createProjectStore({storage:memory({value:{projects,id:'folder'}}),fallback:await localDatabase(announced),notify(){}})
  assert.deepEqual([store.projectsName,store.connected,store.managed],['Work',false,false])
  assert.deepEqual(await store.list(),[])
  await store.forget()
  assert.equal(store.managed,true)
})

test('renaming keeps every other file in the project',()=>{
  const bytes=zipSync({'project.json':strToU8('{"preset":"a","name":"A"}'),'thumbnail.jpg':Uint8Array.of(255,216,3)})
  assert.deepEqual([...unzipSync(renamed(bytes,'B'))['thumbnail.jpg']],[255,216,3])
})
