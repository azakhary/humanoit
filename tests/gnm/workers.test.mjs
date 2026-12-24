// What the workers get of this body: its numbers and none of its functions.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {addonPath} from '../../services/addon-path.mjs'
import {project,calculate} from '../../src/app/models.js'
import {addGarment,createWardrobe} from '../../src/clothing/wardrobe.js'
import {createLayer} from '../../src/clothing/layers.js'
import {libraryCache} from '../../src/clothing/library-cache.js'
import {fitLibraryPiece} from '../../src/clothing/library-fit.js'
import {nightDesigns} from '../../src/clothing/night.js'
import {stretchCuts} from '../../src/clothing/stretch-fit.js'
import {refitStretch} from '../../src/clothing/stretch-fit.js'
import {fittingPose} from '../../src/clothing/tailored.js'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {receive} from '../../src/gnm/motion-worker.js'
import {headPlaces,packBody,placed} from '../../src/head/places.js'
import {previewInput} from '../../src/motion/preview-input.js'
import {prepareSweater} from '../../src/motion/preview-sweater.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file)),state=skip?null:project(undefined,'gnm'),model=skip?null:calculate(body,state)
const worn=type=>addGarment(createWardrobe(),type)
const points=garment=>garment.group.children[0].geometry.attributes.position.array
const apart=(a,b)=>a.reduce((most,v,i)=>Math.max(most,Math.abs(v-b[i])),0)

// The worker cut glasses and a beanie by MetaHuman's vertex numbers, and the beanie hung from the head to the knees.
test('a garment that a worker cuts is the one that the page would cut',{skip},async t=>{
  const cache=libraryCache(()=>{
    let fitting
    return {terminate(){},postMessage(message){
      const {session,item,stretch,positions}=structuredClone(message)
      if(session)fitting={...session,support:{triangles:session.body.triangles}}
      queueMicrotask(()=>this.onmessage({data:fitLibraryPiece(positions?{...fitting,frame:{...fitting.frame,positions}}:fitting,item,stretch)}))
    }}
  },1)
  t.after(cache.clear)
  const items=Object.keys(nightDesigns).map(worn)
  await cache.prepare(body,model,items)
  for(const item of items){
    let read
    const live=createLayer(body,item,model,0,()=>model),prepared=createLayer(body,item,model,0,()=>model,undefined,(...args)=>read=cache.read(...args))
    for(const layer of [live,prepared])layer.update(model,item,0)
    assert.ok(read,item.type+' did not come from the worker')
    assert.ok(points(live).length>0,item.type)
    assert.equal(apart(points(live),points(prepared)),0,item.type)
    live.dispose();prepared.dispose()
  }
})
test('a stretch garment that a worker cuts again is the one that the page would cut',{skip},()=>{
  const ref=fittingPose(body,model),frame=({positions,joints,stature,samples})=>({positions,joints,stature,samples:{4:samples[4]}})
  for(const type of Object.keys(stretchCuts).filter(type=>!type.startsWith('project'))){
    const item=worn(type),{base}=refitStretch(structuredClone(packBody(body)),structuredClone(frame(ref)),structuredClone({type,regions:item.regions}))
    assert.equal(apart(base,refitStretch(body,frame(ref),item).base),0,type)
  }
})
// Without this error a place that is missing in a worker is a MetaHuman vertex on another part of the body.
test('a worker that asks for a place the body did not send is told so',{skip},()=>{
  const {head}=structuredClone(packBody(body))
  assert.equal(placed(head,headPlaces.bridge),body.head.place(headPlaces.bridge))
  assert.throws(()=>placed(head,1),/1/)
})
// The worker that bakes a motion settles a sweater before the motion starts. It cut it with the
// correctives of MetaHuman on joints that were not dressed: an error, or a sweater 50 mm off.
test('the sweater of a baked motion starts from the cut of the page',{skip},async t=>{
  const {document,fetch}=globalThis,item=worn('sweater')
  t.after(()=>Object.assign(globalThis,{document,fetch}))
  let packet
  globalThis.document={baseURI:'http://localhost/'}
  globalThis.fetch=async(_,{body})=>{packet=JSON.parse(body);return new Response(JSON.stringify({positions:packet.positions}),{headers:{'content-type':'application/json'}})}
  const live=createLayer(body,item,model,0)
  live.update(model,item,0)
  const {input:{positions},key}=live.bakeInput()
  const s={...state,wardrobe:{items:[structuredClone(item)]}},sent=structuredClone(previewInput({s,model,runtime:{root:body}},'Idle'))
  await receive(sent)
  const [settled]=sent.items
  await prepareSweater(sent,settled)
  assert.ok(positions.length>3000)
  assert.ok(apart(positions,packet.positions)<1e-6,'the sweater lies '+(1000*apart(positions,packet.positions)).toFixed(1)+' mm off')
  assert.equal(settled.drape.key,key)
})
