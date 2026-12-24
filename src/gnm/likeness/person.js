// A person told in full by the id of their face, so that a fitted face saves, blends,
// undoes and opens like a starter face. The id holds
//   shape   weights of the published face and body components, in standard deviations,
//   eyes    what eye-form.js needs to draw the eyes, in the order of eyeNames,
//   points  how far the skin leaves that shape around evenly spread places, in millimetres.
export const prefix='gnm:person:'
export const eyeNames=['width','height','lower','tilt','show','fold','hood','corner']
export const shapeCount=200,pointCount=150
const version=2,steps={shape:1/2048,eyes:1/4096,points:1/2048},widest=12
const size=1+2*(shapeCount+eyeNames.length+3*pointCount)
// Beyond these an eye form folds, and an id from a file could throw the lids off the face.
const eyeRange={width:[-2.4,3],height:[-2.6,2.4],lower:[-1.2,1.4],tilt:[-2.6,2.8],show:[-.85,.8],fold:[-.6,.9],hood:[0,1],corner:[0,1]}
export const bound=(name,v)=>Math.max(eyeRange[name][0],Math.min(eyeRange[name][1],v))
const whole=x=>Math.max(-32767,Math.min(32767,Math.round(x)))

export function encodePerson({shape,eyes={},points}){
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer)
  bytes[0]=version
  let at=1
  const put=v=>{view.setInt16(at,whole(v),true);at+=2}
  for(let i=0;i<shapeCount;i++)put((shape?.[i]??0)/steps.shape)
  for(const name of eyeNames)put((eyes[name]??0)/steps.eyes)
  for(let i=0;i<3*pointCount;i++)put((points?.[i]??0)/steps.points)
  return prefix+btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}

export function decodePerson(id){
  if(typeof id!=='string'||!id.startsWith(prefix))return null
  const text=id.slice(prefix.length)
  if(text.length!==Math.ceil(size*4/3)||!/^[\w-]+$/.test(text))return null
  const bytes=Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)),view=new DataView(bytes.buffer)
  if(bytes[0]!==version)return null
  let at=1
  const get=()=>{const v=view.getInt16(at,true);at+=2;return v}
  const shape=Float64Array.from({length:shapeCount},()=>Math.max(-widest,Math.min(widest,get()*steps.shape)))
  const eyes=Object.fromEntries(eyeNames.map(name=>[name,bound(name,get()*steps.eyes)]))
  const points=Float64Array.from({length:3*pointCount},()=>get()*steps.points)
  return {shape,eyes,points}
}
export const isPerson=id=>decodePerson(id)!==null
