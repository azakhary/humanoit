import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mannequin} from '../fixtures/mannequin.mjs'

// The solver needs no trained corrective data for a synthetic body. Stub
// the private tables so this runs without a character package.
const hooks=registerHooks({load(url,context,next){
  if(url.endsWith('/src/posing/solver-data.js'))return {format:'module',shortCircuit:true,
    source:'export const drivers=[],twists={},count=0,rows=[],columns=[],basis=[],packed=null,predictor=null'}
  if(url.endsWith('/src/epic/tables.js'))return {format:'module',shortCircuit:true,source:'export default {}'}
  return next(url,context)
}})
const {animateIdentity}=await import('../../src/motion/frame.js')
const {createWristRelief}=await import('../../src/extremities/wrist-relief.js')
const {previewInput}=await import('../../src/motion/preview-input.js')
const {previewBodyKey}=await import('../../src/motion/preview-store.js')
hooks.deregister()

test('wrist support survives a moving take, worker bake and Keep but not a skeleton export',async t=>{
  const {body,rest,skin}=mannequin(),joint=name=>body.jointNames.indexOf(name)
  const hand=joint('hand_l'),anchor=skin.offsets.findIndex(k=>skin.jointIds[k]===hand)
  assert.ok(anchor>=0)
  rest.joints.set([.28,1,0],3*joint('lowerarm_l'))
  rest.positions.set([.50,.991,.021],3*anchor)
  const clip={external:true,body:true,sampler:()=>()=>({}),bind:()=>((t,d)=>d.set([-.52,-.68],9*hand+4))}
  const model={...rest,rest,skin,restPositions:rest.positions,restRotations:rest.rotations,restJoints:rest.joints}
  const digits={wristSupport:100,left:{},right:{wristSupport:0}}
  const s={head:{},look:{},correctives:false,digits}
  const play=(state,captureLocal=false)=>animateIdentity(body,model,state,clip,{faceTrack:false,captureLocal})
  const changing={...s,digits:{left:{},right:{}}}
  const switched=play(changing),raw=switched.pose(0)
  const expected=createWristRelief(body)({...raw,positions:raw.positions.slice()},digits,rest)
  assert.ok(Math.abs(expected.positions[3*anchor+2]-raw.positions[3*anchor+2])>.0001)
  const player=play(s)
  const live=player.pose(0)
  assert.deepEqual(live.positions,expected.positions)
  assert.deepEqual(live.joints,raw.joints)
  assert.deepEqual(live.rotations,raw.rotations)
  assert.deepEqual(player.forDynamics(0,true).positions,expected.positions)
  assert.deepEqual(play(s,true).pose(0).positions,raw.positions)
  changing.digits=digits
  assert.deepEqual(switched.pose(.1).positions,expected.positions)
  const saved=structuredClone(s)
  saved.digits.left.indexPip=20
  player.apply(saved)
  assert.deepEqual(saved.digits,digits)

  const old=globalThis.document
  globalThis.document={baseURI:'file:///'}
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document})
  body.head={previewState:()=>({}),motionTables:()=>({})}
  const input=digits=>structuredClone(previewInput({s:{...s,digits},model,runtime:{root:body}},'Take'))
  const packet=input(digits)
  const worker=animateIdentity(packet.body,packet.model,packet.state,clip,{faceTrack:false})
  assert.deepEqual(worker.pose(0).positions,expected.positions)
  assert.deepEqual(packet.state.digits,{left:{wristSupport:100},right:{}})
  const key=await previewBodyKey(packet,[])
  assert.equal(await previewBodyKey(input({left:{wristSupport:100},right:{}}),[]),key)
  assert.notEqual(await previewBodyKey(input({left:{},right:{}}),[]),key)
})
