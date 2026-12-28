import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {bindDeform} from '../../src/posing/deform.js'

test('sparse skinning preserves affine rows, influence order and in-place input',()=>{
  const a=new Matrix4().set(1,2,3,4,5,6,7,8,9,10,11,12,0,0,0,1)
  const deform=bindDeform([a,new Matrix4()])
  // Two singletons, an empty row, a pair, a cancellation-sensitive
  // triple and a final negative-weight singleton at the origin.
  const skin={
    offsets:Uint32Array.of(0,1,2,2,4,7,8),
    jointIds:Uint16Array.of(0,1,0,1,1,1,1,1),
    weights:Float32Array.of(.5,2,.25,.5,2**54,-(2**54),1,-1)
  }
  const p=Float32Array.of(1,-2,3, 1,-2,3, 4,5,6, 1,-2,3, 1,1,1, 0,0,0)
  const expected=Float32Array.of(5,11,17, 2,-4,6, 0,0,0, 3,4.5,10, 1,1,1, 0,0,0)
  const out=p.slice()
  deform(skin,p,out)
  assert.deepEqual(out,expected)
  // The solver updates its matrices in place between frames.
  a.elements[12]+=4
  expected[0]+=2;expected[9]+=1
  deform(skin,p,p)
  assert.deepEqual(p,expected)
})
