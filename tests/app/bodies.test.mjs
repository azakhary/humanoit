// Asks every installed body what src/app/body-contract.js says the editor may ask of it. A body that
// is not installed is skipped by name.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {build} from 'esbuild'
import {Color} from 'three'
import {addonPath} from '../../services/addon-path.mjs'
import {resolveAsset} from '../../services/epic-paths.mjs'
import {added,askForPack,hasFigure,openWithoutPack} from '../../src/app/bodies.js'
import {contract} from '../../src/app/body-contract.js'
import {bodyCode} from '../../src/app/body-code.js'
import {createPortrait} from '../../src/portrait/index.js'
import {createWardrobe} from '../../src/wardrobe/index.js'
import {getEngine,project} from '../../src/app/models.js'
import {bodyPlaces,headPlaces,rightPlaces} from '../../src/head/places.js'
import {expressionNames} from '../../src/character/expressions.js'

// The controls and the photo fitting of a body belong to a page. Asking for them needs no more
// of one than this.
globalThis.document??={createElement:()=>({}),documentElement:{dataset:{}},addEventListener(){}}
registerHooks({
  resolve:(name,context,next)=>/\.css$|\?url$/.test(name)?{url:'asset:'+name,shortCircuit:true}:next(name,context),
  load:(url,context,next)=>url.startsWith('asset:')?{format:'module',source:'export default ""',shortCircuit:true}:next(url,context)
})

const installed=file=>existsSync(file())
const bodies={
  epic:{file:()=>resolveAsset('public/head/model-v1.bin'),async load(){
    const {loadEpic}=await import('../../src/epic/index.js'),{loadPoseSkin}=await import('../../src/posing/skin.js'),read=key=>readFileSync(resolveAsset(key))
    const body=await loadEpic({poseSkin:await loadPoseSkin({bytes:read('public/posing/skin-v1.bin')}),bytes:read('public/epic/form-v1.bin')})
    await body.enableHead({bytes:read('public/head/model-v1.bin')})
    return body
  }},
  momentum:{file:()=>addonPath('body/momentum.fmr'),async load(){
    const {loadBody,...rest}=await import('../../src/body/index.js'),body=await loadBody({bytes:readFileSync(addonPath('body/momentum.fmr'))})
    return {...body,...rest,engine:'momentum',triangles:body.indices}
  }},
  ...Object.fromEntries(Object.entries(added).map(([id,{file}])=>[id,{file:()=>addonPath(file.replace(/^Addons\//,'')),load:()=>getEngine(id)}]))
}
// Rows of the contract that a body leaves open, or answers with something else.
function open(engine,section,owner){
  const figure=hasFigure(engine),own=Object.hasOwn(added,engine)
  return Object.entries(contract[section]).flatMap(([key,[who,type]])=>{
    const needed=who==='every'||who==='figure'&&figure||who==='added'&&own,given=owner?.[key]
    if(given===undefined||given===null)return needed?[section+'.'+key+' is missing']:[]
    return typeof given===type?[]:[section+'.'+key+' is a '+typeof given+', not a '+type]
  })
}
// The same body with nothing but the answers of the contract. Its own functions still get the
// whole model.
const listed=(section,owner)=>Object.fromEntries(Object.keys(contract[section]).filter(key=>owner[key]!==undefined).map(key=>[key,owner[key]]))
const listedFace=face=>({...listed('face',face),layout:listed('layout',face.layout)})
function listedBody(body,model){
  const head=listed('head',body.head),portrait={...listed('portrait',body.portrait),head}
  return {...listed('body',body),head,portrait:{...portrait,wear(){
    const {head,positions,skull}=body.portrait.wear(model)
    return {head:listedFace(head),positions,skull}
  }}}
}
const listedModel=model=>({...listed('model',model),head:listedFace(model.head)})
// Every point that the portrait and the clothes draw on a body, and the pigment of its face.
function drawn(body,model,look){
  const points=[],take=group=>group.traverse(({geometry})=>{if(geometry)points.push(Array.from(geometry.attributes.position.array))})
  for(const faceFidelity of [false,true]){
    const portrait=createPortrait(body)
    portrait.update(model,{...look,faceFidelity})
    take(portrait.group);points.push(Array.from(portrait.tint))
    portrait.dispose()
  }
  const wardrobe=createWardrobe(body)
  for(const worn of [{bottom:'trousers',outer:'warmup'},{head:'scarf'}]){
    wardrobe.update(model,{...look,outer:'none',bottom:'none',head:'none',...worn})
    take(wardrobe.group)
  }
  return points
}
// Tape marks on vertices that the body does not have draw nothing, without an error.
const marks=(samples,count)=>Object.entries(samples).flatMap(([id,rows])=>rows.flatMap((row,n)=>
  row.length===6&&row.every((value,k)=>Number.isFinite(value)&&(k>2||Number.isInteger(value)&&value>=0&&value<count))?[]:['mark '+n+' of tape '+id+' is ['+Array.from(row)+']']))
const places=(answer,list,count)=>Object.entries(list).flatMap(([name,ids])=>[ids].flat(3).flatMap(id=>{
  let own
  try{own=answer(id)}catch(error){return [name+' '+id+': '+error.message]}
  return Number.isInteger(own)&&own>=0&&own<count?[]:[name+' '+id+' is '+own]
}))

test('every added body is registered with what the menus, the launcher and the workers ask for',async()=>{
  for(const [id,entry] of Object.entries(added)){
    const worker=await import('../../src/'+id+'/motion-worker.js')
    assert.deepEqual([...open(id,'entry',entry),...open(id,'code',await bodyCode(id)),...open(id,'worker',worker)],[])
    assert.equal(project(undefined,id).engine,id)
  }
})
// A bundler stops at the style sheets and the package files that a body leads to.
test('a launcher that bundles the registration gets no code of a body',async()=>{
  const {metafile}=await build({entryPoints:['src/app/bodies.js'],bundle:true,write:false,metafile:true,format:'esm',logLevel:'silent'})
  assert.deepEqual(Object.keys(metafile.inputs).filter(file=>!/^src\/app\/bodies\.js$|^src\/[^/]+\/engine\.js$|^services\/[^/]+-source\.mjs$/.test(file)),[])
})
for(const [id,{file,load}] of Object.entries(bodies))
  test('the '+id+' body answers everything the editor asks of it',{skip:!installed(file)&&'The '+id+' body is not installed.'},async()=>{
    const body=await load(),{head,portrait,appearance,panels}=body,own=Object.hasOwn(added,id)
    const gaps=open(id,'body',body)
    if(hasFigure(id)){
      const model=body.evaluate({},'relaxed',{head:project('neutral',id).head})
      gaps.push(...open(id,'model',model),...open(id,'face',model.head),...open(id,'layout',model.head.layout),...open(id,'head',head))
      assert.equal(model.positions.length,body.anchor.length)
      gaps.push(...marks(model.samples,body.anchor.length/3),...head.measure(model).filter(({value})=>!(value>0)).map(({id})=>'gauge '+id))
      if(own)assert.equal(head.skin(model.positions).length,3*head.vertexCount)
      await head.enablePicking()
      assert.equal(typeof head.picker.query,'function')
    }
    if(own)gaps.push(...open(id,'portrait',portrait),...open(id,'appearance',appearance),...open(id,'panels',panels),...head.photos?open(id,'photos',head.photos):[],
      ...places(body.place,bodyPlaces,body.anchor.length/3),
      ...places(head.place,{...headPlaces,...Object.fromEntries(Object.entries(rightPlaces).map(([name,id])=>[name+' on the right',id]))},head.vertexCount))
    assert.deepEqual(gaps,[])
    if(own)assert.deepEqual(head.mappedExpressions.map(({name,channels})=>[name,Object.keys(channels).filter(channel=>!head.rawControls.includes(channel))]),expressionNames.map(name=>[name,[]]))
    if(own)for(const [name,id] of Object.entries(rightPlaces))assert.equal(head.mirrorVertex(head.place(id)),head.place(headPlaces[name]),name)
  })
// The page took any added body that was installed, and a reload of a MetaHuman project then ended in an
// error instead of the setup of the missing pack.
test('without the MetaHuman pack the page opens on an added body, but not for a MetaHuman',t=>{
  const {location,history}=globalThis,installed=['guest.bin']
  added.guest={file:'guest.bin'}
  t.after(()=>{delete added.guest;Object.assign(globalThis,{location,history})})
  const page=(href,state=null)=>{
    globalThis.history={state,replaceState(next){this.state=next}}
    globalThis.location={href,reload(){}}
  }
  page('http://localhost/editor')
  assert.equal(openWithoutPack(null,installed),true)
  assert.equal(openWithoutPack({engine:'epic'},installed),false)
  assert.equal(openWithoutPack(null,[]),false)
  askForPack()
  assert.equal(openWithoutPack(null,installed),false)
  page('http://localhost/editor?engine=epic')
  assert.equal(openWithoutPack(null,installed),false)
})

// Where an answer is missing from the contract, a tool takes the number of a MetaHuman vertex
// without a word, and the lips or the waist of the next body lie somewhere else.
for(const id of Object.keys(added))
  test('the '+id+' body is drawn and dressed from the answers of the contract alone',{skip:!installed(bodies[id].file)&&'The '+id+' body is not installed.'},async()=>{
    const body=await getEngine(id),state=project(undefined,id)
    const model=body.evaluate({},'relaxed',{head:{...state.head,expression:{jawOpen:.4,smile:.5,blink:.3}}})
    const look={...state.look,clothing:true,mode:'studio',hair:'bun',frame:-1,skin:new Color('#e4b7a6'),hairColor:new Color('#302328'),beardDensity:80,beardLength:20,fuzzDensity:30}
    const whole=drawn(body,model,look),bare=drawn(listedBody(body,model),listedModel(model),look)
    assert.deepEqual(bare.map(points=>points.length),whole.map(points=>points.length))
    for(const [i,points] of whole.entries()){
      assert.ok(points.every(Number.isFinite),'surface '+i)
      assert.equal(points.findIndex((value,k)=>value!==bare[i][k]),-1,'surface '+i)
    }
  })
