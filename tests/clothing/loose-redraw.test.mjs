import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {createLoose} from '../../src/clothing/loose.js'
import {sewnPreset} from '../../src/clothing/sewn-presets.js'
import {editRegion} from '../../src/clothing/wardrobe.js'
import {wearer} from './sewn-stand.mjs'

const step=1/30
// A spoiled vertex is only repaired by another draw.
function draws(piece,frame,item,dt,layers=[],rests=true){
  const xyz=piece.group.children[0].geometry.attributes.position.array
  xyz[0]=NaN
  piece.update(frame,item,dt,'',layers,null,null,undefined,rests)
  return !Number.isNaN(piece.group.children[0].geometry.attributes.position.array[0])
}

test('an awake garment is drawn again only when the body, a layer or the cloth changed',()=>{
  const {body,frame}=wearer(),item=sewnPreset({id:'dressShirt',name:'Shirt'},{body,frame}),piece=createLoose(body,item,frame)
  const on=(dt,layers)=>draws(piece,frame,item,dt,layers)
  const settles=layers=>{assert.ok(on(step,layers));assert.ok(!on(step,layers))}
  try{
    assert.ok(on(0))
    // The first awake frame follows the pieces below. The rest would repeat it.
    settles()
    for(let i=0;i<40;i++)assert.ok(!on(step))
    assert.ok(!piece.active)
    const under={positions:new Float32Array(9),indices:[0,1,2],thickness:.001}
    settles([under])
    under.positions[1]=.01
    settles([under])
    under.thickness=.002
    settles([under])
    assert.ok(on(0,[]))
    settles([])
    piece.pull(12,[0,1,.2])
    for(let i=0;i<3;i++)assert.ok(on(step))
    piece.release()
    settles()
    piece.pin(20)
    settles()
    editRegion(item,'whole','physical','weight',410)
    assert.ok(on(0))
    settles()
    frame.positions[1]+=.001
    settles()
    // Playback and a fitted layer on top still get every draw.
    for(let i=0;i<3;i++)assert.ok(draws(piece,frame,item,step,[],false))
  }finally{piece.dispose()}
})

test('a shirt under a jacket is pressed afresh in every awake frame',()=>{
  const {body,frame}=wearer(),scene=new Group()
  const [shirt,suit]=['dressShirt','suitJacket'].map(id=>sewnPreset({id,name:id},{body,frame}))
  const low=createLoose(body,shirt,frame),high=createLoose(body,suit,frame,{layer:1})
  scene.add(low.group,high.group)
  const both=dt=>[draws(low,frame,shirt,dt),draws(high,frame,suit,dt,[low.cloth])]
  try{
    assert.deepEqual(both(0),[true,true])
    for(let i=0;i<3;i++)assert.deepEqual(both(step),[true,true])
    high.group.visible=false
    assert.ok(draws(low,frame,shirt,0))
    assert.ok(draws(low,frame,shirt,step))
    assert.ok(!draws(low,frame,shirt,step))
  }finally{low.dispose();high.dispose()}
})
