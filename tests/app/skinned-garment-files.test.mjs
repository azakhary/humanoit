// What may leave a project which holds a garment with its own skin. Synthetic.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'

// Stand in for the data of the private character pack, and let a test choose
// the website build.
const stubs={
  '/src/epic/tables.js':'export default {textiles:[]}',
  '/src/posing/solver-data.js':'export const drivers=[],twists=[],count=0,rows=0,columns=0,basis=[],packed=[],predictor=[]',
  '/src/posing/index.js':'export const createPoser=()=>()=>{throw Error("No poser")},createBindCleanup=()=>{},loadPoseSkin=()=>{}'
}
registerHooks({load(url,context,next){
  if(url.endsWith('.css'))return {format:'module',shortCircuit:true,source:''}
  const stub=Object.keys(stubs).find(end=>url.endsWith(end))
  if(stub)return {format:'module',shortCircuit:true,source:stubs[stub]}
  if(url.endsWith('/src/platform/host.js')){
    const loaded=next(url,context)
    const source=String(loaded.source).replace(/export const web=.*/,
      'export let web=false;globalThis.setWebsite=value=>{web=value}')
    return {...loaded,source,shortCircuit:true}
  }
  return next(url,context)
}})
const {outfitStore}=await import('../../src/platform/outfit-library.js')
const {project}=await import('../../src/app/models.js')
const {assemblyProjectFiles,bundle,normalizeProject,readProject,saveOutfit,saveProject}=await import('../../src/app/storage.js')
const {exportAsset}=await import('../../src/app/export.js')
const {voiceLibrary}=await import('../../src/app/voice-panel.js')
const {run}=await import('../../src/automation/files.js')
const {skinExportBlock}=await import('../../src/clothing/own-skin.js')
const {encodeWearer}=await import('../../src/clothing/garment-wearer.js')
const {createTailored}=await import('../../src/clothing/tailored.js')
const {garmentSupport}=await import('../../src/clothing/support.js')
const {wearOutfit}=await import('../../src/clothing/outfits.js')
const {clothingWorkspace}=await import('../../src/clothing/workspace.js')
const {addGarment,createGarment,createWardrobe,packWardrobe}=await import('../../src/clothing/wardrobe.js')
const {run:importGarment}=await import('../../src/automation/garment-import.js')
const {versionOf}=await import('../../src/automation/outfit.js')
const {CommandError}=await import('../../src/automation/errors.js')

const base64=array=>Buffer.from(array.buffer).toString('base64')
// A standing box as the body, with one joint under all of it and one above.
const box=Float32Array.from([0,1,2,3,4,5,6,7].flatMap(i=>[i&1?.2:-.2,i&2?1.7:0,i&4?.1:-.1]))
const faces=Uint32Array.from([0,1,3,0,3,2, 4,6,7,4,7,5, 0,4,5,0,5,1, 2,3,7,2,7,6, 0,2,6,0,6,4, 1,5,7,1,7,3])
const joints=[0,.9,0, 0,1.4,0],rotations=[0,0,0,1, 0,0,0,1]
// Cloth just outside a lower corner of the box.
const cloth=[215,0,110, 260,0,110, 215,60,110]

function geometry(worn=true){
  return {version:3,parts:[{region:'cloth',positions:cloth,indices:[0,1,2]}],
    ...worn&&{wearer:encodeWearer({positions:box,joints,rotations})},
    skin:{version:1,joints:['pelvis'],bindJoints:[0,.9,0],influences:1,
      indices:base64(new Uint16Array(3)),weights:base64(new Uint16Array(3).fill(65535))}}
}
const shirt=(worn,extra={})=>createGarment('projectGarment',{name:'Shirt',geometry:geometry(worn),...extra})
function wardrobeWith(worn=true){
  const wardrobe=createWardrobe()
  addGarment(wardrobe,'projectGarment',{name:'Shirt',geometry:geometry(worn)})
  return wardrobe
}

// Just enough of IndexedDB to keep what is written. The connection is kept by
// the storage module, so there is one store for all tests.
const rows=new Map()
let closed
globalThis.indexedDB={open(){
  const db={transaction(){
    if(closed)throw closed
    const tx={objectStore:name=>({put(row,key){rows.set(name+'/'+key,structuredClone(row));return {}},
      get:key=>({result:structuredClone(rows.get(name+'/'+key))})})}
    queueMicrotask(()=>tx.oncomplete())
    return tx
  }}
  const request={result:db}
  queueMicrotask(()=>request.onsuccess())
  return request
}}

test('a project keeps the skin and the wearer through saving and its archive',async()=>{
  const state=project('neutral')
  state.wardrobe=wardrobeWith()
  const {geometry:kept}=state.wardrobe.items[0]
  await saveProject(state,'thumb','one')
  assert.deepEqual(normalizeProject(rows.get('projects/one').state).wardrobe.items[0].geometry,kept)
  assert.deepEqual((await readProject(await bundle(state))).wardrobe.items[0].geometry,kept)
})

test('the editor saves a fitted outfit, the website refuses it and leaves it out of the recent list',async t=>{
  rows.clear()
  t.after(()=>globalThis.setWebsite(false))
  const wardrobe=wardrobeWith()
  const row=await saveOutfit(wardrobe,'thumb')
  assert.deepEqual(row.data.items[0].geometry,wardrobe.items[0].geometry)
  assert.equal(rows.size,1)
  globalThis.setWebsite(true)
  await assert.rejects(saveOutfit(wardrobe,'thumb'),/shape of its wearer/)
  assert.equal(await saveOutfit(wardrobe,'thumb','history'),null)
  assert.equal(rows.size,1)
  // A skin alone carries no body.
  assert.ok((await saveOutfit(wardrobeWith(false),'thumb')).data.items[0].geometry.skin)
})

// A Projects folder in memory, which records what it was sent.
function projectsFolder(){
  const sent=[]
  let data
  const library={outfits:{state:'ready',folder:'folder'},
    async create(kind,record,folder,bytes){sent.push(record);data=bytes},
    async read(){return data}}
  return {sent,store:outfitStore(()=>({library})),holds:bytes=>{data=bytes}}
}
// Only the PNG header is read, so this needs no image.
function storeMap(size){
  const png=Buffer.alloc(24)
  for(const [at,value] of [[0,0x89504e47],[4,0x0d0a1a0a],[8,13],[12,0x49484452],[16,size],[20,size]])png.writeUInt32BE(value,at)
  const id=createHash('sha256').update(png).digest('hex')
  rows.set('assets/'+id,new Uint8Array(png))
  return id
}

test('an outfit saved to a folder brings its map and wearer to an empty store',async t=>{
  rows.clear()
  t.after(()=>globalThis.setWebsite(false))
  const id=storeMap(2),folder=projectsFolder()
  const wardrobe=wardrobeWith()
  wardrobe.items[0].regions.whole.material.colorMap='asset:'+id
  const row=await folder.store.save(wardrobe,'thumb','Friday','folder')
  assert.equal(row.folder,'folder')
  rows.clear()
  const [item]=(await folder.store.load(row)).items
  assert.deepEqual(item.geometry,wardrobe.items[0].geometry)
  assert.equal(item.regions.whole.material.colorMap,'asset:'+id)
  assert.deepEqual([...rows.keys()],['assets/'+id])

  globalThis.setWebsite(true)
  await assert.rejects(folder.store.save(wardrobe,'thumb','Friday','folder'),/shape of its wearer/)
  assert.equal(folder.sent.length,1)
  // One which is already there can be worn.
  assert.equal((await folder.store.load(row)).items.length,1)
})

test('an outfit file holds a wardrobe and nothing of a character',async()=>{
  rows.clear()
  const state={...project('neutral'),wardrobe:wardrobeWith()}
  const attached=createHash('sha256').update('file').digest('hex')
  rows.set('assets/'+attached,new Uint8Array(Buffer.from('file')))
  const wear=bytes=>readProject(bytes,undefined,{wardrobeOnly:true})
  assert.equal((await wear(await bundle(state))).wardrobe.items.length,1)
  const {wardrobe,...bare}=state
  for(const other of [
    {...state,attachments:{hairline:{id:attached,name:'Photo.png'}}},
    {...state,preset:'asian'},
    {...state,rig:{version:1}},
    bare
  ])await assert.rejects(wear(await bundle(other)),/outfit file/)
  await assert.rejects(wear(new TextEncoder().encode(JSON.stringify(state))),/outfit file/)
  const folder=projectsFolder()
  folder.holds(new TextEncoder().encode('broken'))
  await assert.rejects(folder.store.load({id:'a',folder:'folder'}),
    {message:'This outfit file is damaged or was saved by a newer version of Humanoit. It was left unchanged.'})
})

test('a folder outfit comes back whole, with hidden layers and what was baked',async()=>{
  rows.clear()
  const folder=projectsFolder()
  const wardrobe=wardrobeWith()
  const drape={version:1,key:'a'.repeat(24),rotations:[0,0,0,1],offsets:'AAAAAAAA'}
  addGarment(wardrobe,'sweater',{visible:false,drape})
  const mark={id:1,kind:'run',side:'l',region:'leg',point:[.1,.5,0],normal:[0,0,1],tangent:[1,0,0],
    width:.01,length:.1,progress:.5,seed:7}
  addGarment(wardrobe,'stocking',{damageBake:{version:1,chart:1,generator:1,marks:[mark]}})
  assert.deepEqual(Object.fromEntries(wardrobe.items.map(item=>[item.type,[item.visible,!!item.drape,!!item.damageBake]])),
    {projectGarment:[true,false,false],sweater:[false,true,false],stocking:[true,false,true]})
  const row=await folder.store.save(wardrobe,'thumb','Friday','folder')
  rows.clear()
  assert.deepEqual(await folder.store.load(row),wardrobe)
})

test('a failure of the browser storage is not reported as a damaged file',async t=>{
  rows.clear()
  const folder=projectsFolder()
  const wardrobe=wardrobeWith()
  wardrobe.items[0].regions.whole.material.colorMap='asset:'+storeMap(2)
  const row=await folder.store.save(wardrobe,'thumb','Friday','folder')
  rows.clear()
  const failure=closed=new DOMException('The storage is closed.','InvalidStateError')
  t.after(()=>closed=undefined)
  await assert.rejects(folder.store.load(row),error=>error===failure)
})

test('a missing map and a thirteenth map stop an outfit before anything is sent',async()=>{
  rows.clear()
  const folder=projectsFolder()
  const missing=wardrobeWith()
  missing.items[0].regions.whole.material.colorMap=reference
  await assert.rejects(folder.store.save(missing,'thumb','Friday','folder'),/Missing source file/)
  const many=createWardrobe()
  for(let i=0;i<5;i++){
    const item=addGarment(many,'projectGarment',{name:'Shirt '+i,geometry:geometry()})
    const [color,normal,orm]=[1,2,3].map(n=>'asset:'+storeMap(3*i+n))
    Object.assign(item.regions.whole.material,{colorMap:color,normalMap:normal,roughnessMap:orm+':orm'})
  }
  await assert.rejects(folder.store.save(many,'thumb','Friday','folder'),/up to 12 stored garment maps/)
  assert.deepEqual(folder.sent,[])
})

test('a saved outfit worn on a second body is refitted there, or named as unfit',async()=>{
  const {data}=await saveOutfit(wardrobeWith(),'thumb')
  const state={wardrobe:createWardrobe(),look:{clothing:true}}
  wearOutfit(state,data)
  const [item]=state.wardrobe.items
  assert.deepEqual(item.geometry,geometry())
  const body={jointNames:['pelvis','head'],triangles:faces,anchor:new Float32Array(box.length)}
  const wide=box.map((v,i)=>i%3===1?v:1.3*v)
  const skin={offsets:Uint32Array.from({length:9},(_,i)=>i),jointIds:new Uint32Array(8),weights:new Float64Array(8).fill(1)}
  const model={positions:wide,restPositions:wide,joints:Float32Array.from(joints),restJoints:Float32Array.from(joints),
    rotations:Float32Array.from(rotations),restRotations:Float32Array.from(rotations),skin,skinMatrices:null,stature:170}
  assert.equal(garmentSupport(body,model,item).status,'available')
  const layer=createTailored(body,item,{identity:()=>model})
  layer.update(model,item,0)
  // The corner moved 6 cm out, and the cloth with it.
  assert.ok(Math.abs(layer.positions[0]-cloth[0]*.001-.06)<.001,String(layer.positions[0]))
  layer.dispose()
  const other={...model,positions:new Float32Array(27)}
  assert.match(garmentSupport(body,other,item).reason,/vertex count/)
})

const models=['glb','obj','assembly','animation','game','vrm']
const others=['csv','maps','faceMaps','faceCurves','bodyState','faceState','templates']

test('only visible weighted garments prevent model export',async()=>{
  const hidden=shirt(true,{visible:false})
  assert.deepEqual(await assemblyProjectFiles({wardrobe:{items:[hidden]}}),{})
  for(const kind of [...models,'voice'])assert.equal(skinExportBlock([hidden],kind),undefined,kind)
  for(const item of [shirt(false),shirt(true)]){
    const ctx={s:{engine:'epic',look:{},wardrobe:{items:[createGarment('boots'),item]}}}
    for(const kind of models)await assert.rejects(exportAsset(ctx,kind,()=>assert.fail(kind)),/skin weights/,kind)
    for(const kind of others)assert.equal(skinExportBlock(ctx.s.wardrobe.items,kind),undefined,kind)
    // Enough of a character for its measurements.
    const measured={s:{...ctx.s,engine:'other',name:'Test',targets:{}},bounds:{},model:{values:{height:170}},
      body:{controls:[{id:'height',group:'Body',label:'Height',metric:true}]}}
    const saved=[]
    await exportAsset(measured,'csv',(...file)=>saved.push(file))
    assert.equal(saved.length,1)
    const [csv,name,type]=saved[0]
    assert.match(csv,/"Body","Height","cm","","170"/)
    assert.equal(name,'Test.csv')
    assert.equal(type,'text/csv')
    // A kind added later is blocked until it is listed.
    assert.match(skinExportBlock(ctx.s.wardrobe.items,'somethingNew'),/skin weights/)
  }
  for(const kind of models)assert.equal(skinExportBlock([createGarment('boots')],kind),undefined,kind)
})

test('MCP export stops with the same message before asking for any terms',async()=>{
  const ctx={s:{engine:'epic',look:{},wardrobe:{items:[shirt(false)]}},task(){assert.fail('export started')}}
  for(const preset of ['rigged','animation','game']){
    await assert.rejects(run(ctx,'humanoit_export',{preset},{signal:new AbortController().signal,progress(){}}),
      {message:/skin weights/},preset)
  }
})

// Enough of a document to build the voice panel and press its button.
function element(tag){
  const attributes={}
  return {tag,children:[],className:'',dataset:{},style:{setProperty(){}},
    classList:{add(){},remove(){},toggle(){},contains:()=>false},
    append(...children){this.children.push(...children)},
    appendChild(child){this.children.push(child)},
    add(child){this.children.push(child)},
    replaceChildren(...children){this.children=children},
    setAttribute(key,value){attributes[key]=String(value)},
    getAttribute:key=>attributes[key]??null,
    addEventListener(){},querySelectorAll:()=>[]}
}
const every=node=>typeof node!=='object'?[]:[node,...node.children.flatMap(every)]
const text=node=>typeof node!=='object'?String(node):node.children.map(text).join('')

test('a voice take with its GLB stops as well',async t=>{
  const {document,Option}=globalThis
  globalThis.document={createElement:element,createElementNS:(_,tag)=>element(tag)}
  globalThis.Option=function(name){return Object.assign(element('option'),{name})}
  t.after(()=>Object.assign(globalThis,{document,Option}))
  const errors=[],id='a'.repeat(64)
  const ctx={s:{wardrobe:{items:[shirt(false)]},look:{},attachments:{['voice_'+id]:{id,name:'take.wav',duration:1,peaks:[1]}}},
    error:e=>errors.push(e.message),stage:{figure:{}},motion:{stop(){assert.fail('export started')}},
    task(){assert.fail('export started')}}
  const area=element('div')
  voiceLibrary(ctx).panel(area,{state:()=>({})})
  const button=every(area).find(node=>node.tag==='button'&&text(node)==='Export GLB and audio')
  await button.onclick()
  assert.equal(errors.length,1)
  assert.match(errors[0],/skin weights/)
})

test('MCP import says why a version 3 record is refused',async t=>{
  const {document}=globalThis
  globalThis.document={querySelector:()=>null}
  t.after(()=>{globalThis.document=document})
  const whole=geometry()
  const damaged=[
    [{...whole,version:2},/^Version 2 project geometry/],
    [{...whole,skin:undefined},/^A wearer record takes a skin record/],
    [{...whole,version:1},/^Use version 1 project geometry, or version 3/],
    [{...whole,parts:[...whole.parts,{...whole.parts[0],region:'two'}]},/^Version 3 geometry is one/],
    [{...whole,skin:{...whole.skin,indices:'AAAA'}},/^Skin indices do not match/],
    [{...whole,wearer:{...whole.wearer,version:2}},/^Use a version 1 wearer record/]
  ]
  for(const [bad,message] of damaged){
    const file=packWardrobe(wardrobeWith())
    file.items[0].geometry=bad
    const ctx={s:{engine:'epic',look:{},wardrobe:createWardrobe()},edit:()=>assert.fail('imported')}
    const data=Buffer.from(JSON.stringify(file)).toString('base64')
    await assert.rejects(importGarment(ctx,'humanoit_import_garment',
      {version:versionOf(ctx),format:'garment.json',chunk:{offset:0,data,final:true}},
      {signal:new AbortController().signal,guard(){}}),error=>{
      assert.ok(error instanceof CommandError,error.stack)
      assert.match(error.message,message)
      return true
    })
  }
})

test('Save garment writes no file with the shape of a wearer',()=>{
  const errors=[]
  const ctx={s:{engine:'epic',look:{},wardrobe:wardrobeWith()},error:e=>errors.push(e.message)}
  clothingWorkspace(ctx).saveGarment()
  assert.equal(errors.length,1)
  assert.match(errors[0],/shape of its wearer/)
})

const reference='asset:'+'a'.repeat(64)

test('Save garment writes no file which names stored maps',()=>{
  const wardrobe=wardrobeWith(false)
  wardrobe.items[0].regions.whole.material.colorMap=reference
  const errors=[]
  const ctx={s:{engine:'epic',look:{},wardrobe},error:e=>errors.push(e.message)}
  clothingWorkspace(ctx).saveGarment()
  assert.equal(errors.length,1)
  assert.match(errors[0],/maps stored in this project/)
})

test('MCP import refuses references to stored maps, in a region or in the look of the author',async t=>{
  const {document}=globalThis
  globalThis.document={querySelector:()=>null}
  t.after(()=>{globalThis.document=document})
  const inRegion=item=>{item.regions.whole.material.colorMap=reference}
  const inAuthor=item=>{item.author={material:{shader:'woven',colorMap:reference}}}
  for(const name of [inRegion,inAuthor]){
    const file=packWardrobe(wardrobeWith(false))
    name(file.items[0])
    const ctx={s:{engine:'epic',look:{},wardrobe:createWardrobe()},edit:()=>assert.fail('imported')}
    const data=Buffer.from(JSON.stringify(file)).toString('base64')
    await assert.rejects(importGarment(ctx,'humanoit_import_garment',
      {version:versionOf(ctx),format:'garment.json',chunk:{offset:0,data,final:true}},
      {signal:new AbortController().signal,guard(){}}),{message:/Stored map references cannot be imported/})
  }
})
