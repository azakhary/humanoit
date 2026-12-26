// The eyeballs of the GNM head: finer globes in the size and place of the published
// ones, in the form the shared cornea and iris are drawn on.
import {Vector3} from 'three'
import {irisCentre} from '../../portrait/iris.js'
import {corneaRadius as cap} from './places.js'

const rings=44,spokes=72
// The eye looks slightly down in its socket, so that the lids cover a little of both
// edges of the iris. In metres.
const drop=.0008

// The pole lies on the line of sight, where the rings are the closest.
function sphere(){
  const points=[0,0,1],faces=[]
  for(let r=1;r<rings;r++)for(let s=0;s<spokes;s++){
    const polar=Math.PI*(r/rings)**1.25,around=2*Math.PI*s/spokes
    points.push(Math.sin(polar)*Math.cos(around),Math.sin(polar)*Math.sin(around),Math.cos(polar))
  }
  points.push(0,0,-1)
  const at=(r,s)=>r===0?0:r===rings?1+(rings-1)*spokes:1+(r-1)*spokes+s%spokes
  for(let r=0;r<rings;r++)for(let s=0;s<spokes;s++){
    const [a,b,c,d]=[at(r,s),at(r+1,s),at(r+1,s+1),at(r,s+1)]
    if(b!==c)faces.push(a,b,c)
    if(a!==d)faces.push(a,c,d)
  }
  return {points:Float32Array.from(points),faces:Uint32Array.from(faces)}
}

// ids are the outer vertices of the published right and left eyeball.
export function createEyeballs(ids){
  const {points,faces}=sphere(),v=new Vector3()
  function globe(positions,h,at,gaze){
    const centre=new Vector3(...at)
    const radii=ids[h].map(i=>v.fromArray(positions,3*i).distanceTo(centre)).sort((a,b)=>a-b)
    // The cornea is a small part of the published eyeball, so the median is the globe.
    const radius=radii[radii.length>>1],height=radii.at(-1)-radius,out=new Float32Array(points.length)
    for(let i=0;i<out.length;i+=3){
      v.fromArray(points,i).multiplyScalar(radius)
      if(v.z>0)v.z+=height*Math.max(0,1-(v.x*v.x+(v.y+drop)**2)/(cap*cap))**2
      if(gaze)v.applyQuaternion(gaze)
      v.add(centre).toArray(out,i)
    }
    return out
  }
  // Where the drawing of the iris has its origin, for a globe at this centre.
  function origin(h,centre){
    const [x,y]=irisCentre(h?1:-1)
    return [1000*centre[0]-x,1000*centre[1]-1600-1000*drop-y,1000*centre[2]]
  }
  return {faces,globe,origin}
}
