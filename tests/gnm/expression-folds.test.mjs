import {test} from 'node:test'
import assert from 'node:assert/strict'
import {expressionFolds} from '../../src/gnm/photo/expression-folds.js'
import {withoutFolds} from '../../src/gnm/photo/photo-skin.js'
import {location,transfer} from '../../src/app/appearance/transfer.js'
import {mapSize,unpackFaceMap} from '../../src/skin/face-map.js'
import {posedActions} from '../../src/skin/posed-settings.js'

const bare=[190,140,115],skin=paint=>Array.from({length:mapSize**2},(_,i)=>paint(...location(i)))
const fold=(x,y)=>Math.abs(Math.abs(x)-5)<1.2&&y>10&&y<22
const frowning=skin((x,y)=>fold(x,y)?[120,84,66]:bare),plain=skin(()=>bare)
const pose=values=>{
  const side={...Object.fromEntries(posedActions.map(action=>[action,0])),...values}
  return {left:side,right:side}
}
const most=(field,step=1)=>field.reduce((most,v,i)=>i%step||!fold(...location(i/step))?most:Math.max(most,v),0)

test('the folds of a frown come back with the frown, and the rested skin keeps fewer of them',()=>{
  const {depths,rest}=expressionFolds(frowning,plain,pose({frown:.5}))
  assert.ok(most(depths.frown)>.7,'the map of the frown is '+most(depths.frown))
  assert.ok(!depths.smile,'a smile frowns')
  const pigment=atlas=>most(unpackFaceMap(transfer(atlas,bare).faceMap),3)
  assert.ok(pigment(withoutFolds(frowning,rest))<.3*pigment(frowning),'the frown stays in the skin')
})
// The frown of one photo came back as dark stains around the mouth and eyes of a smile.
test('a frown teaches nothing about a smile it only hints at',()=>{
  const cheek=(x,y)=>Math.abs(Math.abs(x)-27)<1.2&&y>-52&&y<-36,photo=skin((x,y)=>fold(x,y)||cheek(x,y)?[120,84,66]:bare)
  const {depths,rest}=expressionFolds(photo,plain,pose({frown:.5,smile:.15,raise:.15}))
  assert.deepEqual(Object.keys(depths),['frown'])
  const dark=unpackFaceMap(transfer(withoutFolds(photo,rest),bare).faceMap).reduce((most,v,i)=>i%3||!cheek(...location(i/3))?most:Math.max(most,v),0)
  assert.ok(dark<20,'the fold stays in the resting skin, '+dark)
})
test('a fold the face already draws in that expression is not drawn twice',()=>{
  assert.ok(!expressionFolds(frowning,frowning,pose({frown:.5})).depths.frown)
})
test('a fold without an expression to make it belongs to the skin',()=>{
  const {depths,rest}=expressionFolds(frowning,plain,pose({}))
  assert.deepEqual(depths,{})
  const pigment=atlas=>most(unpackFaceMap(transfer(atlas,bare).faceMap),3)
  assert.ok(pigment(withoutFolds(frowning,rest))>.8*pigment(frowning),'the fold is lost')
})
