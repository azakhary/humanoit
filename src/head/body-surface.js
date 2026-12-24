import {HEAD} from './archive.js'

// The welded template starts with the portrait (including the collar seam).
// Classify in template space so a taller character or a head turn cannot
// move a vertex into or out of the physics fingerprint.
export const portraitVertex=(anchor,i)=>anchor[i*3+1]>=1.46
const necks=new WeakMap()
function belowHead(points,head){
  if(head.length===1&&!head[0][0])return points.subarray(3*head[0][1])
  const out=new Float32Array(points.length-3*head.reduce((n,[start,end])=>n+end-start,0))
  let from=0,to=0
  for(const [start,end] of [...head,[points.length/3]]){
    const part=points.subarray(3*from,3*start)
    out.set(part,to)
    to+=part.length;from=end
  }
  return out
}
export function bodySurface(points,anchor,collar=true,head=[[0,HEAD]]){
  if(!anchor||!points||points.length!==anchor.length||points.length<=HEAD*3)return points
  const body=belowHead(points,head)
  if(!collar)return body
  let neck=necks.get(anchor)
  if(!neck){
    neck=[]
    for(const [start,end] of head)for(let i=3*start;i<3*end;i+=3)if(!portraitVertex(anchor,i/3))neck.push(i)
    necks.set(anchor,neck)
  }
  const out=new Float32Array(body.length+3*neck.length)
  let j=0
  for(const i of neck){
    // The face solver can change a seam coordinate by one float ULP.
    // Use the garment fitter's 0.1 mm precision and normalize signed zero.
    for(let k=i;k<i+3;k++)out[j++]=(Math.round(points[k]*10000)||0)/10000
  }
  out.set(body,j)
  return out
}
