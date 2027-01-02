import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Euler,Quaternion,Vector3} from 'three'
import {fingertipAnchors,fingertipPoint,fingertipDriver,fingertipLabel,posePoint} from '../../src/posing/fingertips.js'
import {poseDrag} from '../../src/posing/ik.js'
import {fingers} from '../../src/extremities/controls.js'

const rad=Math.PI/180
const close=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
function fixture(){
  const jointNames=['pelvis'],joints=[0,1,0],rotations=[0,0,0,1],positions=[],jointIds=[]
  for(const side of ['l','r'])for(const [k,digit] of fingers.entries()){
    const sign=side==='l'?1:-1,index=jointNames.length
    const y=.9+k*.02,length=.019+k*.003
    jointNames.push(digit+'_03_'+side)
    joints.push(sign*.7,y,0)
    new Quaternion().setFromAxisAngle(new Vector3(1,0,0),side==='l'?0:Math.PI).toArray(rotations,index*4)
    positions.push(sign*(.7+length),y+.002,0,sign*.71,y,0)
    jointIds.push(index,index)
  }
  // An unrelated farther point must not determine a fingertip.
  positions.push(1.5,1,0);jointIds.push(0)
  const count=jointIds.length
  const body={engine:'epic',jointNames,anchor:Float32Array.from(positions),
    offsets:Uint32Array.from({length:count+1},(_,i)=>i),weights:new Float32Array(count).fill(1),
    jointIds:Uint16Array.from(jointIds),topology:{offsets:new Uint32Array(count+1),neighbors:new Uint32Array()}}
  const restJoints=Float32Array.from(joints),restRotations=Float32Array.from(rotations)
  const model={restJoints,restRotations,restPositions:body.anchor.slice(),joints:restJoints.slice(),
    rotations:restRotations.slice(),poseEuler:new Float64Array(joints.length)}
  const s={engine:'epic',angles:{},translations:{}}
  const ctx={body,model,s,poseMirror:false}
  function apply(id,angles){
    const i=jointNames.indexOf(fingertipDriver(id)),q=new Quaternion().fromArray(restRotations,i*4)
    const a=angles.map(x=>x*rad)
    model.poseEuler.set(a,i*3)
    q.multiply(new Quaternion().setFromEuler(new Euler(...a,'ZYX'))).toArray(model.rotations,i*4)
  }
  return {ctx,body,model,s,apply}
}
test('ten virtual fingertips follow individual fitted lengths and current terminal frames',()=>{
  const {body,model,apply}=fixture()
  const names=body.jointNames.slice()
  const tips=fingertipAnchors(body,model)
  assert.equal(tips.length,10)
  for(const t of tips){
    const k=fingers.indexOf(t.name.split('_')[0])
    close(t.point.distanceTo(posePoint(body,model,t.driver)),.019+k*.003)
    assert.ok(!names.includes(t.name))
  }
  const id='index_tip_l',start=fingertipPoint(body,model,id)
  apply(id,[0,0,45])
  const posed=fingertipPoint(body,model,id)
  assert.ok(posed.y>start.y)
  close(posed.distanceTo(posePoint(body,model,'index_03_l')),.022)
  assert.deepEqual(body.jointNames,names)
  assert.equal(fingertipLabel('pinky_tip_r'),'Right little fingertip')
  assert.equal(fingertipAnchors({...body,engine:'momentum'},model).length,0)
  assert.equal(fingertipPoint(body,{},id),null)
})
test('neutral shape edits invalidate the fitted fingertip length, not other digits',()=>{
  const {body,model}=fixture()
  const old=fingertipAnchors(body,model)
  model.restPositions=model.restPositions.slice()
  model.restPositions[6]+=.01
  const next=fingertipAnchors(body,model)
  close(next[1].point.x-old[1].point.x,.01)
  for(let i=0;i<next.length;i++)if(i!==1)close(next[i].point.distanceTo(old[i].point),0)
})
test('dragging DIP flexes only the native last joint and restores exact state at zero',()=>{
  const {ctx,body,model,s,apply}=fixture()
  const id='index_tip_l',driver=fingertipDriver(id)
  s.angles={hand_l:[1,2,3],[driver]:[4,5,6]}
  apply(id,s.angles[driver])
  const old=structuredClone(s.angles),start=fingertipPoint(body,model,id)
  apply(id,[4,5,36])
  const target=fingertipPoint(body,model,id)
  apply(id,old[driver])
  const drag=poseDrag(ctx,id,null,{mirror:false})
  drag(s,target.sub(start))
  assert.deepEqual(s.angles.hand_l,old.hand_l)
  assert.deepEqual(s.angles[driver].slice(0,2),[4,5])
  close(s.angles[driver][2],36,.02)
  assert.deepEqual(Object.keys(s.angles).sort(),[driver,'hand_l'].sort())
  assert.deepEqual(s.translations,{})
  drag(s,new Vector3())
  assert.deepEqual(s.angles,old)
})
test('thumb and finger limits apply, mirror follows the opposite side, Shift can override mirror',()=>{
  const {ctx,s}=fixture()
  const normal=new Vector3(0,0,1),delta=new Vector3(-.1,.1,0)
  ctx.poseMirror=true
  poseDrag(ctx,'index_tip_l',normal)(s,delta)
  close(s.angles.index_03_l[2],60,.02)
  close(s.angles.index_03_r[2],60,.02)
  s.angles={}
  poseDrag(ctx,'thumb_tip_l',normal,{mirror:false})(s,delta)
  close(s.angles.thumb_03_l[2],65,.02)
  assert.equal(s.angles.thumb_03_r,undefined)
  s.angles={}
  poseDrag(ctx,'ring_tip_l',normal,{mirror:false})(s,new Vector3(0,-.1,0))
  close(s.angles.ring_03_l[2],-14,.02)
})
test('perspective drag projects onto the captured view plane',()=>{
  const {ctx,body,model,s,apply}=fixture()
  const id='middle_tip_l',driver=fingertipDriver(id)
  const start=fingertipPoint(body,model,id)
  const eye=new Vector3(.12,.15,.3),normal=eye.clone().normalize(),camera=start.clone().add(eye)
  apply(id,[0,0,42])
  const ray=fingertipPoint(body,model,id).sub(camera)
  const target=camera.clone().addScaledVector(ray,-eye.dot(normal)/ray.dot(normal))
  apply(id,[0,0,0])
  const drag=poseDrag(ctx,id,normal,{eye})
  drag(s,target.sub(start))
  close(s.angles[driver][2],42,.02)
})
