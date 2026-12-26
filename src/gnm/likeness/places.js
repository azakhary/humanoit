// Places spread over the head around which a fitted face may leave the published
// shapes, and how far each of them reaches. They lie closer where a face has more form.
import {smooth} from '../../math/mesh.js'

// Distance between neighbours in millimetres on the reference face, whose middle lies
// between nose and eyes.
const apart=([x,y,z])=>7.5+9*smooth(28,75,Math.hypot(x,1.1*(y+22)))+14*smooth(70,-10,z)
const reach=2.7

// chart holds reference positions and template positions in metres, usable says which
// vertices take part and lip tells the upper lip (1) from the lower one (-1).
export function spreadPlaces({chart,template,usable,lip,count}){
  const n=chart.length/3,mm=i=>[1000*chart[3*i],1000*chart[3*i+1]-1600,1000*chart[3*i+2]]
  const step=Float32Array.from({length:n},(_,i)=>apart(mm(i))),nearest=new Float32Array(n).fill(Infinity),centres=[]
  const between=(a,b)=>1000*Math.hypot(template[3*a]-template[3*b],template[3*a+1]-template[3*b+1],template[3*a+2]-template[3*b+2])
  let next=usable.findIndex(Boolean)
  while(centres.length<count){
    centres.push(next)
    let best=-1
    for(let i=0;i<n;i++){
      if(!usable[i])continue
      nearest[i]=Math.min(nearest[i],between(i,next)/step[i])
      if(best<0||nearest[i]>nearest[best])best=i
    }
    next=best
  }
  return centres.map(c=>{
    const ids=[],weights=[],r=reach*step[c]
    for(let i=0;i<n;i++){
      // The lips touch but move apart.
      const d=(between(i,c)+(lip[i]*lip[c]<0?.6*r:0))/r
      if(d<1){ids.push(i);weights.push((1-d)**4*(4*d+1))}
    }
    return {ids:Uint32Array.from(ids),weights:Float32Array.from(weights)}
  })
}
