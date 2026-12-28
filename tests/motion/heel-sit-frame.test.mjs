import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mannequin} from '../fixtures/mannequin.mjs'

// The solver needs no trained corrective data for a synthetic body. Stub
// the private tables so this runs without a character package.
registerHooks({load(url,context,next){
  if(url.endsWith('/src/posing/solver-data.js'))return {format:'module',shortCircuit:true,
    source:'export const drivers=[],twists={},count=0,rows=[],columns=[],basis=[],packed=null,predictor=null'}
  if(url.endsWith('/src/epic/tables.js'))return {format:'module',shortCircuit:true,source:'export default {}'}
  return next(url,context)
}})
const {animateIdentity}=await import('../../src/motion/frame.js')
const {footTests,footTestSolver}=await import('../../src/motion/foot-tests.js')
const {createPoser}=await import('../../src/posing/index.js')
const {normals}=await import('../../src/math/mesh.js')

function keep(id){
  const {body,rest,skin}=mannequin()
  const project={digits:{left:{},right:{}},dynamics:{},angles:{},translations:{},correctives:false,head:{},look:{}}
  const model={positions:rest.positions.slice(),normals:normals(rest.positions,body.triangles),joints:rest.joints.slice(),
    rotations:rest.rotations.slice(),restPositions:rest.positions,restJoints:rest.joints,restRotations:rest.rotations,
    rest,skin,head:rest.head,values:[],digits:project.digits}
  const motion=animateIdentity(body,model,project,footTests[id],{ground:true})
  const live=motion.pose(2,true).joints.slice()
  const saved=structuredClone(project)
  motion.apply(saved)
  // The editor grounds a pose unless it carries its own root height.
  const kept=createPoser({...body,poseSkin:null})(rest,'a',{angles:saved.angles,poseOffsets:saved.poseOffsets,
    correctives:false,ground:saved.keepRootHeight!==true})
  let floor=Infinity
  for(let i=1;i<kept.positions.length;i+=3)floor=Math.min(floor,kept.positions[i])
  const pelvis=body.jointNames.indexOf('pelvis')*3+1
  return {saved,floor,drop:Math.abs(kept.joints[pelvis]-live[pelvis])}
}

test('keeping a frame of Sit on heels leaves the character on the floor',()=>{
  const {saved,floor,drop}=keep('FootKneel')
  assert.equal(saved.keepRootHeight,undefined)
  assert(Math.abs(floor)<.001,'lowest point '+floor)
  assert(drop<.001,'pelvis moved '+drop)
})

test('the standing foot tests still keep their own root height',()=>{
  const {saved,floor}=keep('FootRaise')
  assert.equal(saved.keepRootHeight,true)
  assert(Math.abs(floor)<.02,'lowest point '+floor)
})

test('Sit on heels replants when pose correctives change',()=>{
  const {body,rest}=mannequin()
  // Bend about local Z and let a synthetic corrective shift the ankle.
  const ankle=body.jointNames.indexOf('foot_l'),q=Math.SQRT1_2
  rest.rotations.set([0,q,0,q],4*ankle)
  const corrective={rows:[9*ankle+2],columns:[1],values:[.012],
    drivers:[[ankle,Math.PI/2,0,false,2,[0,1],[0,0,0,1,0,0,q,q]]]}
  function player(){
    const capture=footTestSolver(body,{rest},{digits:{}},createPoser(body,corrective),footTests.FootKneel)
    const d=new Float64Array(body.jointNames.length*9)
    return correctives=>capture({lower:1},rest,d,{clearance:false,correctives}).joints.slice()
  }
  const pose=player(),off=pose(false),on=player()(true)
  assert.notDeepEqual(off,on)
  assert.deepEqual(pose(),on)
  assert.deepEqual(pose(false),off)
})
