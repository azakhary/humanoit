import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {request} from 'node:http'
import {readFile} from 'node:fs/promises'
import {createNeuralRoutes,injectNR} from '../../integrations/neural-viewport/routes.mjs'
import {webServer} from '../../deploy/web.mjs'

test('local neural injection adds the precise same-origin panel script once',()=>{
  const memory=new Map([['/editor.html',Buffer.from('<html><body>editor</body></html>')]])
  injectNR(memory)
  assert.equal(memory.get('/editor.html'),'<html><body>editor<script type="module" src="/nr/view.js"></script></body></html>')
  assert.throws(()=>injectNR(new Map([['/editor.html','broken']])),/shell/)
})

test('web files are pinned, unlisted paths denied, missing model fails closed',()=>{
  const adapter=createNeuralRoutes('missing-model-file.dll')
  const send=(status,type,body)=>({status,type,body})
  const missing=()=>({status:404})
  assert.equal(adapter.nrRoute('/nr/view.js',send,missing).status,200)
  for(const path of ['/nr/../weights.mjs','/nr/weights.mjs','/nr/upstream/LICENSE','/nr/weights/model/../../model.dll'])
    assert.equal(adapter.nrRoute(path,send,missing).status,404)
  const bad=adapter.nrRoute('/nr/weights/manifest.json',send,missing)
  assert.equal(bad.status,503)
  assert(!bad.body.includes('missing-model-file'))
})

async function withServer(adapter,fn){
  const server=webServer(adapter?{neural:adapter}:undefined)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  try{await fn(base,server.address().port)}finally{server.close();await once(server,'close')}
}

test('default server does not expose neural routes or weights',async()=>{
  await withServer(null,async base=>{
    assert.equal((await fetch(base+'/nr/view.js')).status,404)
    assert.equal((await fetch(base+'/nr/weights/manifest.json')).status,404)
  })
})

test('explicit loopback HTTP endpoint supports GET and HEAD, denies paths and foreign hosts',async()=>{
  await withServer(createNeuralRoutes('missing-model-file.dll'),async(base,port)=>{
    const get=await fetch(base+'/nr/view.js')
    assert.equal(get.status,200)
    assert.equal(get.headers.get('cache-control'),'no-store')
    assert.equal(get.headers.get('cross-origin-resource-policy'),'same-origin')
    const bytes=await get.arrayBuffer()
    const head=await fetch(base+'/nr/view.js',{method:'HEAD'})
    assert.equal(head.status,200)
    assert.equal(Number(head.headers.get('content-length')),bytes.byteLength)
    assert.equal((await head.arrayBuffer()).byteLength,0)
    assert.equal((await fetch(base+'/nr/weights.mjs')).status,404)
    assert.equal((await fetch(base+'/nr/weights/manifest.json')).status,503)
    const foreign=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,path:'/nr/view.js',headers:{host:'untrusted.example'}},res=>{res.resume();resolve(res.statusCode)})
      req.on('error',reject);req.end()
    })
    assert.equal(foreign,404)
  })
})

test('authorized local model can be verified without distributing bytes',{skip:!process.env.HUMANOIT_NR_MODEL},()=>{
  const adapter=createNeuralRoutes(process.env.HUMANOIT_NR_MODEL)
  const send=(status,type,body)=>({status,type,body})
  const missing=()=>({status:404})
  const result=adapter.nrRoute('/nr/weights/manifest.json',send,missing)
  assert.equal(result.status,200)
  const manifest=JSON.parse(result.body)
  assert.equal(manifest.totals.blockCount,71)
  assert.equal(manifest.totals.tensorCount,153)
  for(const stage of manifest.stages){
    const res=adapter.nrRoute('/nr/weights/model/'+stage.file,send,missing)
    assert.equal(res.status,200)
    assert.equal(res.body.length,stage.packedByteLength)
  }
})

test('frame lifecycle keeps the split control while invalidating stale imagery',async()=>{
  const panel=await readFile(new URL('../../integrations/neural-viewport/view.js',import.meta.url),'utf8')
  const stage=await readFile(new URL('../../src/studio/stage.js',import.meta.url),'utf8')
  assert.match(panel,/id="auto" checked/)
  assert.match(panel,/enabled=false/)
  assert.match(panel,/hideImage\(frameCount>0\)/)
  assert.match(panel,/if\(!gate.current\(id\)\|\|src!==canvas\(\)\|\|!enabled\)return/)
  assert.match(stage,/if\(!studioOnly\)host.dispatchEvent\(new Event\('humanoit-frame'\)\)/)
})

test('synthetic frame results cannot publish once camera or pose changes',async()=>{
 const {frameGate,syntheticPixels}=await import('../../integrations/neural-viewport/frame-gate.js')
 const gate=frameGate(),frame=new Uint8ClampedArray([10,20,30,255])
 let complete
 const id=gate.begin(),pending=new Promise(r=>complete=r)
 const result=pending.then(()=>gate.current(id)?syntheticPixels(frame):null)
 gate.invalidate()
 complete()
 assert.equal(await result,null)
 const next=gate.begin()
 assert.equal(gate.current(next),true)
 assert.notDeepEqual(syntheticPixels(frame),frame)
 assert.deepEqual(frame,new Uint8ClampedArray([10,20,30,255]))
 gate.invalidate()
 assert.equal(gate.current(next),false)
})
test('synthetic mode exposes no weight routes',()=>{
 const adapter=createNeuralRoutes(null,{synthetic:true})
 const memory=new Map([['/editor.html','<body>editor</body>']])
 adapter.injectNR(memory)
 assert.match(memory.get('/editor.html'),/synthetic=1/)
 assert.equal(adapter.nrRoute('/nr/weights/manifest.json',(status)=>status,()=>404),404)
})

test('closing during pending work rejects the result and releases resources exactly once',async()=>{
 const {frameGate}=await import('../../integrations/neural-viewport/frame-gate.js')
 const gate=frameGate()
 let done,release=0,presented=0
 const id=gate.begin(),pass=new Promise(r=>done=r).then(()=>{if(gate.current(id))presented++}).finally(()=>gate.finish(id,()=>release++))
 gate.close();done();await pass
 assert.equal(presented,0);assert.equal(release,1)
 const first=gate.begin(),latest=gate.begin()
 assert.equal(gate.current(first),false);assert.equal(gate.current(latest),true)
 gate.finish(first,()=>release++)
 assert.equal(release,1)
})
