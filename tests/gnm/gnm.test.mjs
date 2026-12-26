import {test} from 'node:test'
import assert from 'node:assert/strict'
import asset from '../../src/gnm/foot-asset.json' with {type:'json'}
import {applyFootResidual,footTopology,installFootResidual} from '../../src/extremities/foot-residual.js'

test('each toenail of the toed foot follows the last bone of its own toe',()=>{
  // Weight rows shifted against the vertex list tear the foot when posed.
  assert.equal(asset.weights.length,asset.positions.length/3)
  for(const [toe,nail] of Object.entries(asset.nails))for(const i of nail){
    const row=asset.weights[i]
    let best=0
    for(let k=2;k<row.length;k+=2)if(row[k+1]>row[best+1])best=k
    assert.equal(asset.weightBones[row[best]],toe+'_02',toe+' vertex '+i)
  }
})

test('a fitted surface registers against the neutral surface, not a rescaled control template',t=>{
  const points=[.1,.02,0, .1,.06,0, .1,.02,.15, .13,.02,.15]
  const neutral={anchor:Float32Array.from(points),jointBase:Float32Array.from([10,8,0, 10,2,11])}
  const data={
    // Feet moved and enlarged for the sculpt's measured thresholds.
    anchor:Float32Array.from(points,(v,i)=>i%3===1?v:v*1.2+.01),
    jointBase:Float32Array.from([13,8,0, 13,2,13]),
    jointNames:['foot_l','ball_l'],triangles:Uint32Array.from([0,1,2, 1,3,2]),neutral
  }
  const fit=new ArrayBuffer(16*(1+4+4)),words=new Uint32Array(fit)
  words.set([0x31524648,footTopology(data),4,4])
  for(let side=0;side<2;side++)for(let i=0;i<4;i++)words[4+16*side+4*i]=i
  installFootResidual(fit)
  t.after(()=>installFootResidual(null))
  const positions=Float32Array.from(points),joints=Float32Array.from(neutral.jointBase,v=>v*.01)
  assert.ok(applyFootResidual(data,1,100,positions,joints,{positions:Float32Array.from(points),joints:joints.slice()}))
  positions.forEach((v,i)=>assert.ok(Math.abs(v-points[i])<1e-6,'coordinate '+i+' moved'))
})
