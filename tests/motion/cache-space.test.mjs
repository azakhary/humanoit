// The bundled motion tables are private. Playback space does not depend on them.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {sittingCache} from '../../src/motion/sitting-store.js'

registerHooks({load:(url,context,next)=>url.endsWith('/src/epic/tables.js')?
  {format:'module',source:'export default {}',shortCircuit:true}:next(url,context)})
const {streamSitting}=await import('../../src/motion/sitting-stream.js')

function database(t){
  const pages=new Map(),sizes=new Map()
  const key=k=>JSON.stringify(k)
  const read=value=>{
    const request={result:structuredClone(value)}
    queueMicrotask(()=>request.onsuccess?.())
    return request
  }
  const db={close(){},transaction(){
    const tx={objectStore(name){
      const store=name==='pages'||name==='frames'?pages:sizes
      return {
        get:k=>read(store.get(key(k))),
        getAll:range=>{
          if(!range)return read([...store.values()])
          const [actor,track,start]=range.lower
          return read(Array.from({length:range.upper[2]-start+1},(_,i)=>
            store.get(key([actor,track,start+i]))).filter(Boolean))
        },
        put:(v,k)=>store.set(key(k),structuredClone(v)),
        delete:k=>store.delete(key(k))
      }
    }}
    setImmediate(()=>tx.oncomplete())
    return tx
  }}
  globalThis.indexedDB={open(){
    const request={result:db}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  t.after(()=>{delete globalThis.indexedDB})
  return {pages,sizes}
}

function quota(t,estimate){
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{hardwareConcurrency:4,storage:{estimate:async()=>estimate}}})
  t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator)
}
const plain=v=>({samples:[{positions:[new Float32Array(3000).fill(v)]}],layouts:[{}]})

test('older takes make room for a new one when browser storage is nearly full',async t=>{
  const {sizes}=database(t)
  for(const id of [0,1])await sittingCache('old').write(id,plain(.1))
  const bytes=[...sizes.values()][0].bytes
  quota(t,{quota:100000,usage:100000})
  const store=sittingCache('new')
  await store.coverage()
  assert.equal(await store.room(),2*bytes,'evictable pages count as free')
  assert.ok(await store.write(0,plain(.2),true))
  assert.ok(await store.write(1,plain(.2),true))
  assert.deepEqual([...sizes.values()].map(r=>r.key),['new','new'])
  assert.equal(await store.write(2,plain(.2),true),undefined,'a take never evicts itself')
})

test('a take that cannot be cached still plays in sections',{timeout:5000},async t=>{
  database(t)
  quota(t,{quota:10,usage:10})
  const points=new Float32Array(9),empty=new Float32Array(0)
  const input={
    body:{anchor:points,triangles:new Uint16Array()},
    model:{rest:{headProjection:[]},restPositions:points,
      head:{anchor:points,teeth:empty,lashes:empty,eyeLeft:empty,eyeRight:empty,raw:empty}},
    fullTake:true,take:{fps:30,stride:3,count:136,length:4.5},state:{},startTime:0
  }
  globalThis.Worker=class{
    terminate(){}
    postMessage({start,end}){
      const samples=Array.from({length:end-start+1},()=>({positions:[points.slice(),points.slice()],layout:{meshes:[]}}))
      queueMicrotask(()=>this.onmessage({data:{samples}}))
    }
  }
  t.after(()=>{delete globalThis.Worker;delete globalThis.self})
  const messages=[]
  const {promise,resolve,reject}=Promise.withResolvers()
  globalThis.self={postMessage(data){
    messages.push(data)
    if(data.error)reject(Error(data.stack||data.error))
    if(data.ready)resolve(data)
  }}
  await streamSitting(input)
  const ready=await promise
  assert.equal(ready.coverage.fullTake,false)
  assert.equal(messages.filter(m=>m.uncached).length,1,'the editor explains it once')
})
