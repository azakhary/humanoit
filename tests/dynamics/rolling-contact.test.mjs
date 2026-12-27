import test from 'node:test'
import assert from 'node:assert/strict'
import {mannequin} from '../fixtures/mannequin.mjs'
import {createDynamics} from '../../src/dynamics/engine.js'
import {normals} from '../../src/math/mesh.js'

function fixture(left,right){
  const {body,rest,skin}=mannequin()
  const model={...rest,rest,skin,restPositions:rest.positions,restJoints:rest.joints,
    digits:{left:{padResponse:left,soleFriction:100},right:{padResponse:right,soleFriction:100}},normals:normals(rest.positions,body.triangles)}
  const engine=createDynamics(body,model)
  function pose(z=0,lift=0,planted=false){
    // The heel rises without horizontal displacement of any material point.
    const move=p=>p.map((x,i)=>i%3===2?x+z:i%3===1&&x<.13?x+lift*Math.max(0,.12-p[i+1]):x)
    return {...model,joints:move(model.joints),positions:move(model.positions),planted}
  }
  return {engine,pose}
}

test('a moving pressure centre is not slip, including transitions into and out of a plant',()=>{
  const roll=(l,r,from=false,to=false)=>{
    const {engine,pose}=fixture(l,r)
    engine.step(pose(0,0,from))
    return engine.step(pose(0,.04,to),{},{},1/60).dynamics.feet.map(f=>f.slip)
  }
  const [a,b]=roll(0,0)
  assert.ok(a>.001&&b>.001)
  assert.ok(roll(100,0)[0]<1e-9)
  assert.equal(roll(100,0)[1],b)
  assert.equal(roll(0,100)[0],a)
  assert.ok(roll(0,100)[1]<1e-9)
  assert.ok(roll(1,100)[0]>.95*a&&roll(1,100)[0]<a)
  assert.ok(roll(100,100,true)[0]<1e-9)
  assert.ok(roll(100,100,false,true)[0]<1e-9)
  assert.equal(roll(100,100,true,true)[0],a)
})

test('unchanged contact distribution preserves the original tangential drag and its history',()=>{
  const {engine,pose}=fixture(100,0)
  const slip=k=>{
    const f=engine.step(pose(Math.min(k,10)*.0005),{friction:100},{},k/60)
    const [a,b]=f.dynamics.feet
    assert.equal(a.slip,b.slip)
    return a.slip
  }
  for(let k=0;k<10;k++)slip(k)
  const saved=engine.snapshot(),stop=slip(10)
  assert.ok(Math.abs(stop-.005)<1e-7)
  for(let k=11;k<20;k++)assert.equal(slip(k),stop)
  engine.restore(saved)
  assert.equal(slip(10),stop)
})

test('a flat pivot ignores alternating sub-millimetre sole height noise',()=>{
  const {engine,pose}=fixture(100,100)
  for(let k=0;k<12;k++){
    const p=pose(),c=Math.cos(k*.025),s=Math.sin(k*.025)
    for(const a of [p.positions,p.joints])for(let i=0;i<a.length;i+=3)if(a[i+1]<.132){
      // Level the mannequin tube and alternate its low end by 0.05 mm.
      if(a===p.positions)a[i+1]+=(-.0072*(a[i+2]+.055)+.00005*Math.abs((k%2?.165:-.055)-a[i+2]))/.22
      const x=a[i]-.09,z=a[i+2]-.055
      a[i]=.09+c*x+s*z
      a[i+2]=.055-s*x+c*z
    }
    assert.ok(engine.step(p,{},{},k/60).dynamics.feet[0].slip<.00001)
  }
})

test('partial response cannot re-engage released drag under a large vertical heel rise',()=>{
  for(const friction of [70,100])for(const rise of [.016,.022,.033333]){
    let legacy
    for(const weight of [0,1,25,50,75,100]){
      const {engine,pose}=fixture(weight,100-weight)
      const p=pose()
      for(const a of [p.positions,p.joints])for(let i=1;i<a.length;i+=3)if(a[i]<.132){
        a[i]+=rise*Math.max(0,Math.min(1,(.12-a[i+1])/.055))
      }
      engine.step(pose(),{friction})
      const [l,r]=engine.step(p,{friction},{},1/60).dynamics.feet
      legacy??=l.slip
      assert.ok(Math.abs(l.slip-legacy*(1-weight*.01))<1e-9)
      assert.ok(Math.abs(r.slip-legacy*weight*.01)<1e-9)
    }
    assert.ok(rise>.03?legacy===0:legacy>.001)
  }
})
