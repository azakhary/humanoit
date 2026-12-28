import test from 'node:test'
import assert from 'node:assert/strict'
import {toeBaseSample} from '../../src/extremities/toe-base.js'
import {createDigitSculpt} from '../../src/extremities/sculpt.js'
import {controlsFor,toes} from '../../src/extremities/controls.js'
import {captureFeet,applyFeet} from '../../src/extremities/foot-presets.js'

test('fullness follows the individual roots and protects contact, sole and nail',()=>{
  for(const [j,z] of [141,146,142,134,119].entries()){
    const side=(nx,y=10,end=z+20,room=1,nail=0)=>toeBaseSample(0,y,z,nx,0,j,end,room,nail)
    assert.ok(side(1).width>0)
    assert.equal(side(1).width,-side(-1).width)
    assert.equal(side(1).x,0)
    assert.equal(side(1,0),undefined)
    assert.equal(side(1,10,z),undefined)
    assert.equal(side(1,10,z+20,0),undefined)
    assert.equal(side(1,10,z+20,1,1),undefined)
  }
})

test('the little toe curve rolls opposite sides without extending to the tip or web',()=>{
  const probe=(x,y,z)=>toeBaseSample(x,y,z,1,0,4,138,1,0)
  const back=probe(49,8,116),front=probe(49,12,120)
  assert.ok(back.x>0&&front.x>0&&back.z<0&&front.z>0)
  assert.equal(probe(38,10,119).x,0)
  assert.equal(probe(50,10,139),undefined)
  assert.equal(probe(49,0,116),undefined)
})

test('toe root edits round trip as shape settings with side overrides, without pose',()=>{
  const preset=captureFeet({digits:{toeBaseFullness:61,littleToeCurve:100,right:{littleToeCurve:0}},look:{}})
  const state={digits:{left:{},right:{}},look:{}}
  applyFeet(state,preset,'both',{pose:false})
  const side=s=>controlsFor(state.digits,s,'shape')
  assert.equal(side('left').toeBaseFullness,61)
  assert.equal(side('right').toeBaseFullness,61)
  assert.equal(side('left').littleToeCurve,100)
  assert.equal(side('right').littleToeCurve,0)
  assert.equal(controlsFor({},'left','shape'),null)
})

test('closing the fourth web or filling both roots does not invert the crease',()=>{
  const jointNames=['root'],joints=[0,0,0],rotations=[0,0,0,1]
  const positions=[],triangles=[],jointIds=[],weights=[],offsets=[0]
  function joint(name,x,z){
    joints.push(x,.012,z)
    rotations.push(0,-Math.SQRT1_2,0,Math.SQRT1_2)
    return jointNames.push(name+'_l')-1
  }
  joint('foot',.162,.006)
  joint('ball',.162,.127)
  const rays=toes.map((id,i)=>{
    const x=.15+.014*i,ray=joint(id+'_01',x,.122)
    joint(id+'_02',x,.137)
    return ray
  })
  // Two opposing strips. A 0.2 mm shared fold opens into a 2 mm free gap.
  for(const side of [-1,1]){
    const d=side<0?3:4
    for(const [half,z] of [[.0001,.128],[.0001,.131],[.001,.14],[.001,.146]]){
      const blend=half<.001
      const i=positions.length/3
      for(const y of [.009,.015]){
        positions.push(.199+side*half,y,z)
        jointIds.push(rays[d]);weights.push(blend?.82:1)
        if(blend){jointIds.push(rays[7-d]);weights.push(.18)}
        offsets.push(weights.length)
      }
      if(z>.128){
        const faces=[i-2,i-1,i,i,i-1,i+1]
        triangles.push(...(side<0?faces:faces.reverse()))
      }
    }
  }
  const anchor=Float32Array.from(positions)
  const sculpt=createDigitSculpt({jointNames,jointBase:joints.map(x=>x*100),anchor,triangles,jointIds,weights,offsets})
  const rest={positions:anchor,joints:Float32Array.from(joints),rotations:Float32Array.from(rotations)}
  for(const left of [{toeGap45:-75},{toeBaseFullness:100}]){
    const p=sculpt(rest,{left}).positions
    for(let k=0;k<12;k+=3)assert.ok(p[k+24]>p[k])
    const free=p[36]-p[12]
    if(left.toeGap45)assert.ok(Math.abs(free-.0005)<1e-6)
    else assert.ok(free<.002&&free>0)
  }
})
