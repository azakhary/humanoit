import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stateFor} from '../../src/app/runtime.js'
import {bundle,checkedRecipe,normalizeProject,readProject,saveAsset} from '../../src/app/storage.js'
import {addGarment,createWardrobe} from '../../src/clothing/wardrobe.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'
import {captureLipPreset,checkedLipPreset} from '../../src/lips/recipe.js'
import {applyFace,faceDocument,faceJSON,parseFace} from '../../src/precision/document.js'

test('a saved GNM project reopens as GNM with its measurements and hand settings',()=>{
  const saved=stateFor(undefined,'gnm')
  saved.targets={height:182,'i:face_003':1.5}
  saved.digits={grip:40,left:{toeCurl:20},right:{}}
  const s=normalizeProject(JSON.parse(JSON.stringify(saved)))
  assert.equal(s.engine,'gnm')
  assert.deepEqual(s.targets,saved.targets)
  assert.equal(s.digits.grip,40)
  assert.equal(s.digits.left.toeCurl,20)
  delete saved.look.handDetail
  assert.equal(normalizeProject(JSON.parse(JSON.stringify(saved))).look.handDetail,undefined)
})

// Three of the six photos have places that only this body knows, and a place that the reader does not
// know is dropped without a word. Clothes and faces travel in files of their own.
test('six photos, clothes, motion settings and faces come back from the file of a GNM project',async t=>{
  const {indexedDB}=globalThis,assets=new Map()
  t.after(()=>{if(indexedDB)globalThis.indexedDB=indexedDB;else delete globalThis.indexedDB})
  const store={get:id=>({result:assets.get(id)}),put:(bytes,id)=>({result:assets.set(id,bytes)})}
  const transaction=()=>{const t={objectStore:()=>store};queueMicrotask(()=>t.oncomplete());return t}
  globalThis.indexedDB={open(){const q={result:{transaction}};queueMicrotask(()=>q.onsuccess());return q}}
  const s=stateFor(undefined,'gnm'),photos=['Front','Left','Right','Photo4','Photo5','Photo6'].map(place=>'faceReference'+place)
  for(const [i,slot] of photos.entries())
    s.attachments[slot]=await saveAsset(Uint8Array.of(255,216,i),'photo '+i+'.jpg',{height:.3,x:0,y:i/100,flip:false})
  s.wardrobe=createWardrobe()
  addGarment(s.wardrobe,'skirt')
  s.dynamics={weight:140}
  s.faceLibrary=[{...captureFace(s),id:crypto.randomUUID(),name:'Ada',thumb:'data:image/jpeg;base64,AAAA'}]
  const saved=normalizeProject(JSON.parse(JSON.stringify(s))),file=await bundle(saved)
  assets.clear()
  const opened=await readProject(file)
  assert.deepEqual(Object.keys(opened.attachments).sort(),photos.toSorted())
  assert.equal(assets.size,6)
  assert.deepEqual(opened.attachments,saved.attachments)
  assert.equal(opened.wardrobe.items[0].type,'skirt')
  assert.deepEqual(opened.wardrobe,saved.wardrobe)
  assert.equal(opened.dynamics.weight,140)
  assert.equal(opened.faceLibrary[0].engine,'gnm')
  assert.deepEqual(opened.faceLibrary,saved.faceLibrary)
})

// Such a file opened with a body of missing points, or ten kilometres tall.
test('a GNM project with damaged numbers is refused or opens without them',()=>{
  const open=damage=>{const s=stateFor(undefined,'gnm');damage(s);return normalizeProject(JSON.parse(JSON.stringify(s)))}
  for(const offset of ['x',null,[0,0,0],[0,0,0,0,0,-1],[0,9,0,0,0,0]])
    assert.throws(()=>open(s=>{s.poseOffsets={hand_l:offset}}),/invalid joint offsets/,JSON.stringify(offset))
  assert.deepEqual(open(s=>{s.poseOffsets={hand_l:[0,.01,0,0,0,0]}}).poseOffsets,{hand_l:[0,.01,0,0,0,0]})
  assert.deepEqual(open(s=>{s.targets={height:1e6,chest:'90',waist:null,'i:face_003':1.5,hips:98}}).targets,{'i:face_003':1.5,hips:98})
})

// Points and regions are vertex numbers of one mesh.
test('a face saved on GNM opens on GNM again and is refused on a MetaHuman',()=>{
  const s=stateFor(undefined,'gnm')
  s.head.values={noseWidth:40}
  const card=checkedRecipe(JSON.parse(JSON.stringify(captureFace(s)))),other=stateFor(undefined,'gnm')
  useFace(other,card)
  assert.equal(other.head.values.noseWidth,40)
  assert.throws(()=>useFace(stateFor(undefined,'epic'),card),/another body/)
  assert.ok(checkedRecipe({...captureFace(stateFor(undefined,'epic')),engine:'epic'}))
  const {engine,...untagged}=card
  assert.throws(()=>useFace(other,untagged),/another body/)
})

test('lips saved in a GNM project come back when it is opened again',()=>{
  const s=stateFor(undefined,'gnm')
  s.head.values={mouthWidth:30}
  const row=checkedLipPreset({...captureLipPreset(s),id:crypto.randomUUID(),name:'Wide',thumb:'data:image/jpeg;base64,AAAA'})
  s.lipLibrary=[row]
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(s))).lipLibrary,[row])
})

test('an exported GNM face file opens on GNM and not on another mesh',()=>{
  const head={hasIdentity:()=>true,neutral(){}},s=stateFor(undefined,'gnm')
  s.head.values={noseWidth:40}
  const file=JSON.parse(faceJSON(faceDocument(s.head,s.look,'Face','gnm')))
  assert.equal(parseFace(file,head,'gnm').head.values.noseWidth,40)
  assert.throws(()=>parseFace(file,head),/another body/)
  assert.throws(()=>parseFace(JSON.parse(faceJSON(faceDocument(s.head,s.look))),head,'gnm'),/another body/)
})

// A new project starts with it on, and a face file that does not name it switches it off.
test('face fidelity stays off when a GNM project is opened again',()=>{
  const saved=stateFor(undefined,'gnm'),reopen=()=>normalizeProject(JSON.parse(JSON.stringify(saved))).look.faceFidelity
  assert.equal(reopen(),true)
  saved.look.faceFidelity=false
  assert.ok(!reopen())
  saved.look.faceFidelity=true
  const plain=JSON.parse(faceJSON(faceDocument({preset:'neutral'},{},'Plain','gnm')))
  applyFace(saved,parseFace(plain,{hasIdentity:()=>true,neutral(){}},'gnm'))
  assert.ok(!reopen())
})
