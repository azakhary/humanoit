import {test} from 'node:test'
import assert from 'node:assert/strict'
import {browTarget} from '../../src/app/auto-align/brow-image.js'
import {traceBrow} from '../../src/app/auto-align/brow-trace.js'
import {containBrows} from '../../src/gnm/photo/brow-target.js'

const frame={span:300,image:(u,v)=>[u,v],
  seed:[-1,1].map(dir=>Array.from({length:5},(_,i)=>[240+dir*(45+i*32),90]))}
// Two dark brows of this half width on plain skin, or the skin alone.
function photo(half){
  const data=new Uint8ClampedArray(480*180*4)
  for(let x=0;x<480;x++)for(let y=0;y<180;y++){
    const dx=Math.abs(x-240),hair=half&&dx>=42&&dx<=166&&Math.abs(y-90)<=half
    data.set([...hair?[62,45,39]:[180,140,119],255],4*(480*y+x))
  }
  return {data,width:480,height:180}
}
function crop({data,width:w},{x,y,width,height}){
  const out=new Uint8ClampedArray(width*height*4)
  for(let i=0;i<height;i++)out.set(data.subarray(4*((y+i)*w+x),4*((y+i)*w+x+width)),4*i*width)
  return {width,height,x,y,data:out}
}
// The bands of the shared target end a little beyond the visible brow. A brow drawn past them
// looks like a match there, because the hair at their edges passes for skin.
test('a contained brow pays for hair drawn far above and below the one in the photo',()=>{
  const reference=photo(8),plain=()=>browTarget(reference,frame,[0,1].map(i=>traceBrow(reference,frame,i)))
  const contained=containBrows(plain(),reference,frame)
  const loss=(target,half)=>{target.prepare(crop(photo(0),target.rect));return target.compare(crop(photo(half),target.rect)).total}
  assert.ok(loss(contained,34)>loss(contained,14)&&loss(contained,34)>1.5*loss(plain(),34),[loss(contained,14),loss(contained,34),loss(plain(),34)].map(Math.round).join())
  assert.ok(contained.lightest<80,'pale hair over painted skin may stand for a dark brow')
})
