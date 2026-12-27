import {test} from 'node:test'
import assert from 'node:assert/strict'
import {topology} from '../../src/math/mesh.js'
import {seatedCrease} from '../../src/extremities/knee-fold.js'

test('seated crease matches face-order fairing with and without the topology chart',()=>{
  // Two open components, a repeated face and an isolated vertex.
  const anchor=Float32Array.from([0,1,2,3,4,5,6,7,8].flatMap(i=>
    [.01*(i-4),.77+.007*i,.055]))
  const seed=Float64Array.from(anchor,(x,i)=>x+.025*Math.sin(i*1.7))
  const faces=Uint32Array.of(4,1,0, 0,2,4, 4,1,0, 3,5,6, 4,7,1)
  for(const triangles of [faces,faces.slice().reverse()]){
    const body={anchor,triangles}
    const run=rig=>{
      const positions=seed.slice()
      seatedCrease(rig)({positions,kneel:{angle:150}})
      return positions
    }
    const expected=run(body)
    assert.notDeepEqual(expected,seed)
    assert.deepEqual(expected.slice(-3),seed.slice(-3))
    // Omit triangles so that a full face scan cannot silently pass.
    assert.deepEqual(run({anchor,topology:topology(anchor.length/3,triangles)}),expected)
  }
})
