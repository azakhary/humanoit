import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Color,Group,Matrix4,Mesh} from 'three'
import {addonPath} from '../../services/addon-path.mjs'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {project,calculate} from '../../src/app/models.js'
import {createPortrait} from '../../src/portrait/index.js'
import {glb,posedRig} from '../../src/studio/rig-export.js'
import {chunks} from '../../src/rig/sparse.js'
import {expressionNames} from '../../src/character/expressions.js'
import {shapeNormals} from '../../src/rig/surface.js'
import {gameHair} from '../../src/studio/game-hair.js'
import {HEAD} from '../../src/head/archive.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file)),shapes=body?.head.mappedExpressions
const model=(rawExpression={})=>{
  const state=project(undefined,'gnm')
  const m=calculate(body,{...state,pose:'a',head:{...state.head,rawExpression}})
  return {...m,positions:m.positions.slice()}
}
// The rig of an export, with the meshes that it moves by shapes.
function exported(){
  const rest=model(),portrait=createPortrait(body),figure=new Group().add(portrait.group)
  portrait.update(rest,{faceFidelity:true,mode:'studio',hair:'none',frame:0,skin:new Color('#e4b7a6'),hairColor:new Color('#302328')})
  figure.updateMatrixWorld(true)
  const eye=portrait.group.getObjectByName('Left eye'),before=eye.geometry.attributes.position.array.slice()
  const rig=body.assemble(posedRig(body,rest),{model:rest,portrait,shapes})
  const mesh=(name,position)=>{
    const geometry=new BufferGeometry().setAttribute('position',new BufferAttribute(position,3))
    rig.skin(geometry,name)
    return geometry
  }
  const part=name=>mesh(name,portrait.group.getObjectByName(name).geometry.attributes.position.array.slice())
  const skin=mesh('Fitted body',Float32Array.from(Array.from(body.baseIndex).flatMap(id=>Array.from(rest.positions.subarray(3*id,3*id+3)))))
  // What gameHair of src/studio/game-hair.js adds for the choice of solid brows and lashes.
  const solid={},collect=gameHair({cards:'solid'},{body,portrait},{faceFidelity:true,hairColor:new Color('#302328')},skin,rig.skeleton,new Matrix4(),found=>{solid[found.name]=found.geometry})
  portrait.group.traverse(collect)
  return {rest,skin,part,solid,restored:eye.geometry.attributes.position.array.every((v,i)=>v===before[i])}
}
const game=skip?null:exported(),drawn=skip?null:new Set(body.indices)
const at=name=>shapes.findIndex(shape=>shape.name===name)
const peak=(delta,keep=()=>true)=>{
  let most=0
  for(let i=0;i<delta.length;i+=3)if(keep(i))most=Math.max(most,Math.hypot(delta[i],delta[i+1],delta[i+2]))
  return 1000*most
}

test('a shape of the game export puts the skin where the editor puts it',{skip},()=>{
  for(const name of ['eyeBlinkLeft','jawOpen','mouthSmileRight']){
    const delta=game.skin.morphAttributes.position[at(name)],posed=model(shapes[at(name)].channels).positions
    assert.equal(delta.name,name)
    let worst=0
    for(const i of drawn)for(let c=0;c<3;c++){const k=3*body.baseIndex[i]+c;worst=Math.max(worst,Math.abs(game.rest.positions[k]+delta.array[3*i+c]-posed[k]))}
    assert.ok(worst<1e-5,name+' is off by '+1000*worst+' mm')
  }
  assert.ok(game.restored,'The editor goes on with the face it had before the export.')
})
test('every shape moves the face, and one of the left or right its own side',{skip},()=>{
  const skin=game.skin.attributes.position.array,parts=['Left eye','Right eye','Teeth'].map(game.part)
  for(const [n,{name}] of shapes.entries()){
    const delta=game.skin.morphAttributes.position[n].array
    assert.ok(Math.max(peak(delta),...parts.map(part=>peak(part.morphAttributes.position[n].array)))>2,name+' moves nothing')
    const side=/^(?!jaw|mouth(Left|Right)$).*(Left|Right)$/.exec(name)?.[2]
    if(!side)continue
    const [left,right]=[1,-1].map(sign=>peak(delta,i=>sign*skin[i]>.012))
    assert.ok(side==='Left'?left>2*right:right>2*left,name+' moves the left by '+left.toFixed(1)+' and the right by '+right.toFixed(1)+' mm')
  }
})
test('the eyes and the lower teeth go the way that the name of a shape says',{skip},()=>{
  // The mean of the foremost points of an eye stands for the iris.
  const iris=(part,name)=>{
    const rest=part.attributes.position.array,delta=part.morphAttributes.position[at(name)].array
    const front=[...Array(rest.length/3).keys()].sort((a,b)=>rest[3*b+2]-rest[3*a+2]).slice(0,40)
    return [0,1].map(c=>front.reduce((sum,i)=>sum+delta[3*i+c]/front.length,0))
  }
  for(const [side,sign] of [['Left',1],['Right',-1]]){
    const eye=game.part(side+' eye')
    for(const [way,axis,towards] of [['In',0,-sign],['Out',0,sign],['Up',1,1],['Down',1,-1]])
      assert.ok(towards*iris(eye,'eyeLook'+way+side)[axis]>.003,'eyeLook'+way+side)
  }
  const teeth=game.part('Teeth').morphAttributes.position[at('jawOpen')].array
  assert.ok(Math.min(...Array.from({length:teeth.length/3},(_,i)=>teeth[3*i+1]))<-.008)
})
// Solid lashes hang on the lids by the vertices of MetaHuman's, which lie elsewhere on this head.
test('the solid lashes of a game export go down with the lid of a blink',{skip},()=>{
  const lashes=game.solid['Solid lashes'],rest=lashes.attributes.position.array,{array}=lashes.morphAttributes.position[at('eyeBlinkLeft')]
  assert.ok(game.solid['Solid brows'])
  let upper=0,other=0
  for(let i=0;i<array.length;i+=3)if(rest[i]>0)upper=Math.min(upper,array[i+1])
    else other=Math.max(other,Math.abs(array[i+1]))
  assert.ok(upper<-.006,'The left lashes move by '+1000*upper+' mm.')
  assert.ok(other<.0005)
})
// This head has vertices past the count of a MetaHuman head. They kept the light of the resting face.
test('the light follows the skin of a shape',{skip},()=>{
  const skin=game.skin.clone(),n=at('eyeBlinkLeft')
  skin.morphAttributes.position=[game.skin.morphAttributes.position[n]]
  shapeNormals(skin,body,game.rest)
  const turned=skin.morphAttributes.normal[0].array,lit=[...drawn].filter(i=>body.baseIndex[i]>=HEAD&&turned.subarray(3*i,3*i+3).some(Boolean))
  assert.ok(lit.length>300,lit.length+' vertices')
})
// A game that ships the file has to name Google and BodyParts3D, and finds a clip and a face capture by
// the names of bones and shapes. All three are only put together when the file is written.
test('a written game file holds the notices, 52 bones and 51 shapes by their names',{skip},async t=>{
  const reader=globalThis.FileReader
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{if(reader)globalThis.FileReader=reader;else delete globalThis.FileReader})
  const state=project(undefined,'gnm'),rest=model(),portrait=createPortrait(body),geometry=new BufferGeometry()
  portrait.update(rest,{faceFidelity:true,mode:'studio',hair:'none',frame:0,skin:new Color('#e4b7a6'),hairColor:new Color('#302328')})
  for(const name of ['position','normal'])geometry.setAttribute(name,new BufferAttribute(rest[name+'s'].slice(),3))
  const mesh=new Mesh(geometry),group=new Group().add(mesh,portrait.group)
  const figure={group,mesh,geometry,portrait,body,surface:{library:{ready:async()=>{}}},exportNormals:()=>geometry.attributes.normal}
  const {json}=chunks(await glb({figure,look:state.look,model:rest},'Ada',2048,{state,shapes,game:true},{textures:false}))
  for(const owner of [/Google LLC.*Apache License, Version 2\.0/,/BodyParts3D.*CC Attribution 4\.0/])assert.match(json.asset.copyright,owner)
  const limbs=side=>['Shoulder','Arm','ForeArm','Hand',...['Thumb','Index','Middle','Ring','Pinky'].flatMap(finger=>[1,2,3].map(k=>'Hand'+finger+k)),
    'UpLeg','Leg','Foot','ToeBase'].map(name=>side+name)
  const bones=['Hips','Spine','Spine1','Spine2','Neck','Head',...limbs('Left'),...limbs('Right')].map(name=>'mixamorig'+name)
  for(const skin of json.skins)assert.deepEqual(skin.joints.map(i=>json.nodes[i].name).sort(),bones.toSorted())
  const faces=json.meshes.filter(({name})=>name==='Fitted body'||name==='Fitted brow fibers')
  assert.equal(faces.length,2)
  for(const {extras,name} of faces)assert.deepEqual(extras.targetNames,expressionNames,name)
})
