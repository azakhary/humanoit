// Eyelashes of the GNM head. Curved guides grow out of the lid rims; the shared
// strand code draws the hairs between them.
import {Vector3} from 'three'
import {smooth} from '../../math/mesh.js'
import {random} from '../../portrait/surface.js'

const steps=6,columns={upper:58,lower:42}
// Length in millimetres, the heading at the root and the turn to the tip in degrees,
// for the upper and the lower lid. Everything finer is left to the strands.
const kinds={
  default:[[8.4,-14,64],[4.3,-50,42]],
  ShortSparse:[[6.6,-12,52],[3.6,-48,36]],
  ShortFine:[[6.9,-13,57],[3.8,-50,40]],
  ShortThin:[[6.1,-12,50],[3.4,-50,36]],
  LongSlightCurl:[[10.5,-13,47],[5,-48,36]],
  LongCurl:[[10.6,-16,94],[5.1,-50,56]],
  LongThickCurl:[[11.4,-16,100],[5.5,-48,60]]
}
const turn=Math.PI/180

// lids holds the upper and lower rim of the right and the left eye, nasal to temporal.
// drawn is the same neutral skin in the reference frame, with its own centres, where the
// strands are tied to the lids.
export function createLashes(template,lids,drawn){
  const strips=[],stripCounts=[],stripTop=[],guides=[]
  const vary=random(6211),around=amount=>(vary()*2-1)*amount
  let count=0
  lids.forEach((rows,h)=>rows.forEach((row,lower)=>{
    const n=lower?columns.lower:columns.upper
    for(let s=0;s<n;s++){
      const at=[s,s+1].map(k=>.035+(lower?.87:.955)*k/n),own={yaw:around(.17),pitch:around(7),length:1+around(.16)}
      stripCounts.push(steps);stripTop.push(lower?0:1)
      for(let k=0;k<steps;k++)strips.push(count+2*k,count+2*k+1)
      guides.push({h,row,lower,at,own,first:count})
      count+=2*steps
    }
  }))
  const root=new Vector3(),next=new Vector3(),out=new Vector3(),centre=new Vector3()
  // A point along a rim at a share of its length.
  function along(points,row,share,target){
    const lengths=[0]
    for(let i=1;i<row.length;i++)
      lengths.push(lengths[i-1]+Math.hypot(...[0,1,2].map(c=>points[3*row[i]+c]-points[3*row[i-1]+c])))
    const goal=share*lengths.at(-1)
    let k=1
    while(k<row.length-1&&lengths[k]<goal)k++
    const t=(goal-lengths[k-1])/Math.max(1e-9,lengths[k]-lengths[k-1])
    return target.fromArray(points,3*row[k-1]).lerp(next.fromArray(points,3*row[k]),t)
  }
  const opening=(points,h)=>{
    const [upper,lower]=lids[h].map(row=>row[row.length>>1])
    return points[3*upper+1]-points[3*lower+1]
  }
  const open=lids.map((_,h)=>opening(template,h))
  // Where every guide lies for these lids. eyes are the centres of the eyeballs.
  function guide(points,kind,eyes,scale=1,target=new Float32Array(3*count)){
    const shape=kinds[kind]??kinds.default
    for(const {h,row,lower,at,own,first} of guides){
      const [length,rootAngle,bend]=shape[lower],side=h?1:-1
      // A lid that comes down carries its lashes with it.
      const dropped=lower?0:Math.max(0,Math.min(1,1-opening(points,h)/(scale*open[h])))
      at.forEach((share,column)=>{
        along(points,row,share,root)
        out.subVectors(root,centre.fromArray(eyes[h])).setY(0).normalize()
        // Hairs lean away from the nose at the outer corner and towards it at the inner,
        // but keep pointing forward.
        const yaw=.74*Math.atan2(out.x,out.z)+side*(.46*share-.16)+own.yaw
        const reach=.001*scale*length*own.length*(.42+.58*smooth(0,.42,share))*(1-.4*smooth(.76,1,share))
        let pitch=(rootAngle+own.pitch-34*dropped)*turn
        for(let k=0;k<steps;k++){
          root.toArray(target,3*(first+2*k+column))
          const step=reach/(steps-1)
          root.x+=step*Math.sin(yaw)*Math.cos(pitch)
          root.y+=step*Math.sin(pitch)
          root.z+=step*Math.cos(yaw)*Math.cos(pitch)
          pitch+=bend*(1-.45*dropped)*turn/(steps-1)
        }
      })
    }
    return target
  }
  // One upright rectangle of a shared picture per strip, for lashes drawn as cards.
  const across=54,rows=Math.ceil(guides.length/across),uv=new Float32Array(4*steps*guides.length)
  const vertex=Uint32Array.from({length:count},(_,i)=>i),faces=[]
  guides.forEach(({first},s)=>{
    const left=(s%across+.06)/across,right=(s%across+.94)/across,top=Math.floor(s/across)
    for(let k=0;k<steps;k++){
      const v=1-(top+.04+.92*k/(steps-1))/rows,i=first+2*k
      uv.set([left,v,right,v],2*i)
      if(k)faces.push(i-2,i-1,i,i-1,i+1,i)
    }
  })
  return {guide,layout:{strips:Uint32Array.from(strips),stripCounts:Uint8Array.from(stripCounts),stripTop:Uint8Array.from(stripTop),
    lashBase:guide(drawn.points,'default',drawn.centres),lashAtlas:{vertex,faces:Uint32Array.from(faces),uv}}}
}
