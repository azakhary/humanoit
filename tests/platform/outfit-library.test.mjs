// Where outfits are kept. Synthetic.
import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {registerHooks} from 'node:module'

// Stand in for the data of the private character pack.
const stubs={
  '/src/epic/tables.js':'export default {textiles:[]}',
  '/src/posing/solver-data.js':'export const drivers=[],twists=[],count=0,rows=0,columns=0,basis=[],packed=[],predictor=[]',
  '/src/posing/index.js':'export const createPoser=()=>()=>{throw Error("No poser")},createBindCleanup=()=>{},loadPoseSkin=()=>{}'
}
registerHooks({load(url,context,next){
  const stub=Object.keys(stubs).find(end=>url.endsWith(end))
  return stub?{format:'module',shortCircuit:true,source:stubs[stub]}:next(url,context)
}})
const {outfitStore}=await import('../../src/platform/outfit-library.js')
const {projectMiddleware}=await import('../../services/projects.mjs')
const {listOutfits}=await import('../../src/app/storage.js')
const {addGarment,createWardrobe}=await import('../../src/clothing/wardrobe.js')

// Just enough of IndexedDB for the outfits of this browser.
const rows=new Map()
globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})}
globalThis.indexedDB={open(){
  const db={transaction(){
    const tx={objectStore:()=>({
      put(row,key){rows.set(key,structuredClone(row));return {}},
      delete(key){rows.delete(key);return {}},
      getAll:({lower,upper})=>({result:[...rows].filter(([key])=>key>=lower&&key<=upper).map(([,row])=>structuredClone(row))})
    })}
    queueMicrotask(()=>tx.oncomplete())
    return tx
  }}
  const request={result:db}
  queueMicrotask(()=>request.onsuccess())
  return request
}}

const thumb='data:image/jpeg;base64,AAAA'
function wardrobe(){
  const made=createWardrobe()
  addGarment(made,'custom',{name:'Shirt'})
  return made
}

// The editor's own library of the local server, over a real one.
const real=globalThis.fetch
async function localServer(t){
  rows.clear()
  const root=await mkdtemp(join(tmpdir(),'humanoit-outfits-'))
  const handler=projectMiddleware(root)
  const server=createServer((req,res)=>{
    req.url=req.url.slice('/api/humanoit/projects'.length)||'/'
    handler(req,res)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const state={root,sent:[],lose:null}
  globalThis.fetch=async(url,{headers,body,method})=>{
    const response=await real(origin+url,{method,body,headers:{...headers,origin}})
    if(method==='POST'){
      state.sent.push({url,body})
      if(state.lose?.(url)){
        state.lose=null
        throw TypeError('Connection lost.')
      }
    }
    return response
  }
  t.after(async()=>{
    globalThis.fetch=real
    server.close()
    server.closeAllConnections()
    await rm(root,{recursive:true,force:true})
  })
  return state
}
const folderFiles=async root=>(await readdir(join(root,'Library','outfit'))).sort()

test('an outfit is saved to the Projects folder, worn from it and deleted from it',async t=>{
  const {root}=await localServer(t),store=outfitStore(),worn=wardrobe()
  assert.deepEqual(store.place(),{state:'ready',folder:'local'})
  const saving=store.save(worn,thumb,' Friday ','local')
  worn.items[0].name='Changed later'
  const row=await saving
  assert.deepEqual([row.name,row.thumb,row.folder],['Friday',thumb,'local'])
  assert.deepEqual(await folderFiles(root),[row.id+'.humanoit',row.id+'.json'])
  assert.deepEqual(await store.list(),[row])
  assert.equal((await store.load(row)).items[0].name,'Shirt')
  assert.equal(rows.size,0)
  await store.remove(row)
  assert.deepEqual(await store.list(),[])
  assert.deepEqual(await folderFiles(root),[row.id+'.humanoit','removed'])
  // A dialog which still shows it cannot wear it.
  await assert.rejects(store.load(row),{status:404,message:'This outfit is no longer in your library.'})
})

test('a lost answer sends the same bytes with the same ID again',async t=>{
  const server=await localServer(t),store=outfitStore()
  server.lose=url=>!url.includes('data=1')
  const row=await store.save(wardrobe(),thumb,'Friday','local')
  const data=server.sent.filter(({url})=>url.includes('data=1'))
  assert.equal(data.length,2)
  assert.equal(data[0].url,data[1].url)
  assert.equal(data[0].body,data[1].body)
  assert.deepEqual(await folderFiles(server.root),[row.id+'.humanoit',row.id+'.json'])
})

test('a folder which fails keeps nothing in this browser, and says what it holds',async t=>{
  const {root}=await localServer(t),store=outfitStore()
  await store.save(wardrobe(),thumb,'Here','local')
  rows.set('outfit:library:a',{id:'a',name:'Browser',thumb,updated:1,data:wardrobe()})
  await rm(root,{recursive:true})
  await assert.rejects(store.save(wardrobe(),thumb,'Friday','local'),{status:503,message:/not available/})
  assert.equal(rows.size,1)
  await assert.rejects(store.list(),error=>{
    assert.deepEqual(error.entries.map(row=>row.name),['Browser'])
    return true
  })
  // The wording of presets does not reach the user.
  await writeFile(root,'')
  globalThis.fetch=async()=>{throw TypeError('Connection lost.')}
  await assert.rejects(store.save(wardrobe(),thumb,'Friday','local'),
    {message:'Connection lost. Check Saved outfits before saving again.'})
  assert.equal(rows.size,1)
})

test('only outfits of this editor with an embedded picture are listed from the folder',async t=>{
  const {root}=await localServer(t),store=outfitStore()
  const row=await store.save(wardrobe(),thumb,'Friday','local')
  const path=join(root,'Library','outfit',row.id+'.json')
  const record=JSON.parse(await readFile(path,'utf8'))
  for(const identity of [{version:1,thumb:'https://example.test/a.jpg'},{version:1,thumb:[thumb]},{version:2,thumb},{version:1}]){
    await writeFile(path,JSON.stringify({...record,identity}))
    assert.deepEqual(await store.list(),[],JSON.stringify(identity))
  }
})

test('outfits with the same ID in both places are separate',async t=>{
  await localServer(t)
  const store=outfitStore(),row=await store.save(wardrobe(),thumb,'Disk','local')
  rows.set('outfit:library:'+row.id,{id:row.id,name:'Browser',thumb,updated:1,data:wardrobe()})
  assert.deepEqual((await store.list()).map(({name,folder})=>[name,folder]),[['Disk','local'],['Browser',undefined]])
  await store.remove((await store.list())[1])
  assert.deepEqual((await store.list()).map(({name})=>name),['Disk'])
})

test('the place of a save follows the library, and a swapped folder is refused',async()=>{
  rows.clear()
  const calls=[]
  let outfits
  const library={get outfits(){return outfits},
    async create(kind,record,folder){calls.push(['create',folder])},
    async list(){calls.push(['list']);return []}}
  const store=outfitStore(()=>({library,authorize:async()=>{
    calls.push(['authorize'])
    outfits={state:'ready',folder:'mine'}
  }}))
  for(const other of [{state:'none'},{state:'browser'}]){
    outfits=other
    rows.clear()
    assert.equal((await store.save(wardrobe(),thumb,'Friday')).folder,undefined)
    assert.deepEqual((await store.list()).map(row=>row.name),['Friday'])
  }
  assert.deepEqual(calls,[])

  outfits={state:'locked',folder:'mine'}
  await assert.rejects(store.list(),error=>{
    assert.equal(error.message,'Allow access to the Projects folder to see the outfits saved there.')
    assert.equal(error.entries.length,1)
    return true
  })
  await store.save(wardrobe(),thumb,'Friday','mine')
  assert.deepEqual(calls,[['authorize'],['create','mine']])
  assert.equal((await listOutfits()).length,1)

  for(const folder of [undefined,'other'])
    await assert.rejects(store.save(wardrobe(),thumb,'Friday',folder),
      {status:409,message:'The Projects folder changed. Check Saved outfits, close this and try again.'})
  assert.equal(calls.length,2)
  assert.equal(rows.size,1)
})
