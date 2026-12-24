import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {footCorrectives} from '../../src/gnm/foot.js'
import {handAngles,yieldFingers} from '../../src/gnm/hands.js'
import {createHinges} from '../../src/gnm/hinges.js'
import {topology} from '../../src/math/mesh.js'
import {splitQuads,settle} from '../../src/gnm/refine.js'

// The heel folded on tiptoe between the measured angles, and a corrective of
// fixed size tears the ankle of a small foot.
test('a foot shape blends between its measured angles, holds past the last and scales with the foot',()=>{
  const shape=(degrees,x)=>({bone:'foot',axis:2,degrees,steps:[0],offsets:[x,0,0]})
  const correct=footCorrectives({correctives:[shape(-24,100),shape(-48,300)]},{newStart:[0,1]},['foot_l','foot_r'])
  const lift=(degrees,scale=1)=>{
    const d=new Float64Array(18)
    d[5]=d[14]=degrees*Math.PI/180
    const out=correct(d,new Float32Array(6),new Float32Array(6),[scale,scale])
    return out?[out[0],out[3]].map(v=>Math.round(v*1e5)):null
  }
  assert.deepEqual(lift(-12),[50,-50])
  assert.deepEqual(lift(-36),[200,-200])
  assert.deepEqual(lift(-70),[300,-300])
  assert.deepEqual(lift(-48,.5),[150,-150])
  assert.equal(lift(20),null)
})

// Linear skinning thins a finger bent by 90 degrees to 71 % at the knuckle.
test('a finger bent to a right angle keeps its thickness over the knuckle',()=>{
  const radius=.008,around=16,rows=41
  const jointNames=['hand_l','index_metacarpal_l','index_01_l','index_02_l','index_03_l']
  const at=[-.08,-.06,-.03,0,.022],joints=Float32Array.from(at.flatMap(x=>[x,0,0]))
  const rest=[],jointIds=[],weights=[],offsets=[0],triangles=[]
  for(let r=0;r<rows;r++)for(let a=0;a<around;a++){
    const x=-.02+.04*r/(rows-1),turn=2*Math.PI*a/around,share=Math.min(1,Math.max(0,.5+x/.012))
    rest.push(x,radius*Math.cos(turn),radius*Math.sin(turn))
    jointIds.push(2,3);weights.push(1-share,share);offsets.push(jointIds.length)
    const i=r*around+a,j=r*around+(a+1)%around
    if(r+1<rows)triangles.push(i,j,i+around,j,j+around,i+around)
  }
  const correct=createHinges({jointNames,parents:[-1,0,1,2,3],offsets,jointIds,weights,topology:topology(rows*around,triangles)})
  const bend=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-Math.PI/2),still=new Quaternion()
  const p=new Vector3(),q=new Vector3(),skinned=Float32Array.from(rest)
  for(let i=0;i<rows*around;i++){
    p.fromArray(rest,3*i);q.copy(p).applyQuaternion(bend)
    p.lerp(q,weights[2*i+1]).toArray(skinned,3*i)
  }
  const knuckle=3*(rows>>1)*around,thickness=out=>Math.hypot(out[knuckle],out[knuckle+1],out[knuckle+2])/radius
  assert.ok(thickness(skinned)<.72)
  assert.ok(thickness(correct(rest,joints,[still,still,still,bend,bend],skinned))>.95)
})

// The controls were tuned on straight fingers. A body pose that bends them
// itself drove a full grip through the palm or left it open, and letting the
// pose go at once made a light grip open a curled hand.
test('a grip closes a finger alike in every body pose and never opens it on the way',()=>{
  const names=['_l','_r'].flatMap(tag=>[1,2,3].map(k=>'index_0'+k+tag)),rad=Math.PI/180
  const bend=(grip,own)=>{
    const asked=Object.fromEntries(names.map((name,i)=>[name,[0,0,grip*[49,78,56][i%3]]]))
    const hand=handAngles(null,asked),d=new Float64Array(9*names.length)
    for(const [i,name] of names.entries())d[9*i+5]=own+rad*hand.angles[name][2]
    yieldFingers(d,names,{...hand,hold:Object.fromEntries(names.map(name=>[name,hand.hold[name]]))})
    return [d[14]/rad,d[41]/rad]
  }
  for(const side of [0,1]){
    const straight=bend(1,0)[side]
    assert.ok(straight>85)
    for(const own of [-.4,.7])assert.ok(Math.abs(bend(1,own)[side]-straight)<2)
    for(let grip=.1;grip<=1;grip+=.1)assert.ok(bend(grip,.7)[side]>=bend(grip-.1,.7)[side]-1e-9)
  }
})

test('a finger joint turned by hand moves by that angle on top of a grip',()=>{
  const asked={index_02_l:[0,0,78]}
  const by=handAngles(null,asked,{index_02_l:[0,0,45]}).angles.index_02_l[2]-handAngles(null,asked).angles.index_02_l[2]
  assert.ok(Math.abs(by-45)<1e-9)
})

// A new vertex continued along the wrong edge, which dents the finger.
test('the finer finger mesh stays on the round surface through the published vertices',()=>{
  const around=8,rows=5,positions=[],quads=[]
  for(let r=0;r<rows;r++)for(let a=0;a<around;a++){
    const turn=2*Math.PI*a/around
    positions.push(r,Math.cos(turn),Math.sin(turn))
    if(r+1<rows)quads.push(r*around+a,r*around+(a+1)%around,(r+1)*around+(a+1)%around,(r+1)*around+a)
  }
  const {vertices}=splitQuads(quads,[quad=>quad.every(v=>v>=around&&v<4*around)],rows*around)
  const out=settle(vertices,Float32Array.from([...positions,...Array(3*vertices.count).fill(0)]))
  assert.deepEqual(Array.from(out.slice(0,6)),Array.from(Float32Array.from(positions.slice(0,6))))
  const chord=1-Math.cos(Math.PI/around)
  for(let v=rows*around;v<out.length/3;v++){
    assert.ok(Math.abs(Math.hypot(out[3*v+1],out[3*v+2])-1)<.2*chord)
    assert.ok(Math.abs(2*out[3*v]-Math.round(2*out[3*v]))<1e-6)
  }
})
