import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stubbled} from '../../src/gnm/photo/beard-shade.js'
import {beardOf,renderTones,shaved,stubble,tones,withoutFolds} from '../../src/gnm/photo/photo-skin.js'
import {location,transfer} from '../../src/app/appearance/transfer.js'
import {mapSize,unpackFaceMap} from '../../src/skin/face-map.js'

const skin=paint=>Array.from({length:mapSize**2},(_,i)=>paint(...location(i)))
// Green of the cheeks, the hollow under the lip and the point of the chin, as read from
// sample photos.
test('the shade under a smiling chin is not taken for stubble, and stubble is not taken for skin',()=>{
  const face=(cheek,hollow,point)=>{
    const tone=g=>[g*1.25,g,g*.8],goal={cheek:tone(cheek),chin:tone(hollow),jaw:tone(point)}
    return {goal,beard:stubble(skin((x,y)=>tone(y<-89&&y>-106?point:cheek)),goal)}
  }
  const bare={'a smiling woman':[155,148,124],'the same woman at rest':[154,159,141],'another woman':[118,135,126]}
  for(const [who,tones] of Object.entries(bare))assert.equal(face(...tones).beard,0,who+' grows a beard')
  for(const tones of [[67,76,51],[69,67,46],[134,116,95]])assert.ok(face(...tones).beard>.1,'a chin of '+tones+' is shaved')
  const {goal,beard}=face(69,67,46),clean=shaved(goal,beard)
  assert.ok(clean.jaw[1]>.9*goal.cheek[1],'the stubble darkens the skin of the whole head')
})
// Shares of the light of the cheeks, as read from sample photos.
test('the chin of a woman does not speak for a man',()=>{
  for(const light of [.73,.76,.83])assert.equal(stubbled(light),0,'a bare chin of '+light)
  for(const light of [.28,.48,.5])assert.ok(stubbled(light)>.6,'a bearded chin of '+light)
})
test('a man lit from the side is not as dark as his shaded cheek',()=>{
  const {cheek,face}=tones(skin(x=>x<20?[150,104,75]:[90,58,40]))
  assert.ok(cheek[1]<104&&face[1]===104,'the skin is '+face[1])
})
// Cheeks and plain skin of a fitted face as rendered. Matched on the cheeks, the skin of four
// people came out yellow.
test('the blush of the cheeks is not taken out of the rest of the skin',()=>{
  const {face}=renderTones(skin((x,y)=>Math.abs(x)>12&&y>-50&&y<24?[186,142,112]:[176,140,112]))
  assert.ok(Math.abs(face[0]/face[1]-176/140)<.01,'the skin is taken to be as red as the cheeks')
  assert.ok(Math.abs(face[1]-142)<3,'the skin changes its light')
})
test('a photo that ends above the chin leaves the beard alone',()=>{
  const cut=skin((x,y)=>y<-92?undefined:[190,140,115]),beard=stubble(cut,{cheek:[190,140,115],chin:[180,132,108]})
  assert.deepEqual(beardOf({beardDensity:70},beard),{})
})
test('a photo of a bare chin takes off the beard of the person before',()=>{
  assert.equal({beardDensity:70,...beardOf({beardDensity:70},0)}.beardDensity,0)
  assert.deepEqual(beardOf({beardDensity:33},.8),{},'a trimmed beard is grown over')
})
test('a frown is not painted on the face at rest',()=>{
  const frown=(x,y)=>Math.abs(Math.abs(x)-5)<1&&y>5&&y<22,map=atlas=>unpackFaceMap(transfer(atlas,[190,140,115]).faceMap)
  const photo=skin((x,y)=>frown(x,y)?[140,98,78]:[190,140,115]),dark=map=>map.reduce((most,v,i)=>i%3||!frown(...location((i/3)|0))?most:Math.max(most,v),0)
  assert.ok(dark(map(photo))>100&&dark(map(withoutFolds(photo)))===0)
})
test('the fold of a smile is not painted on the face at rest, and a mole beside it stays',()=>{
  const fold=(x,y)=>Math.abs(Math.abs(x)-23.5)<1&&Math.abs(y+45)<9,mole=(x,y)=>Math.hypot(x-44,y+20)<1.6
  const photo=skin((x,y)=>fold(x,y)||mole(x,y)?[150,105,85]:[190,140,115])
  const dark=(atlas,where)=>{
    const map=unpackFaceMap(transfer(atlas,[190,140,115]).faceMap)
    return Array.from({length:mapSize**2},(_,i)=>where(...location(i))?map[3*i]:0).reduce((a,b)=>Math.max(a,b))
  }
  assert.ok(dark(photo,fold)>100&&dark(withoutFolds(photo),fold)===0)
  assert.ok(dark(withoutFolds(photo),mole)>100)
})
