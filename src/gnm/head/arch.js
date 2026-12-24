// Lips and cheeks rest on the teeth. A narrow mouth that smiles, or a jaw carried
// forward, would otherwise draw the skin through the arch behind it. Metres.
import {smooth,topology} from '../../math/mesh.js'

const bins=44,span=1.55,thin=.0016,least=.4,thick=.005
// Skin is taut. Around a tooth that lifts it, it gives way over about as many vertices.
const reach=24
// How near skin may come to an arch it clears by this much on the template: what
// touches it may stay, and thicker flesh gives way by a part of its depth.
const allowed=clear=>clear<thin?clear:Math.min(thick,thin+least*(clear-thin))
// The teeth that are drawn stand in front of the published ones, whose points are
// read here: a little all around, and more beside the upper back teeth.
const drawn=(upper,angle)=>.001+(upper?.0022*smooth(.35,.8,Math.abs(angle)):0)

// base is the head at rest: skin vertices up to skinCount, with their faces, then ranges
// of the lower and upper teeth with their gums, each [first,count].
export function createTeethRest(base,skinCount,faces,{lower,upper}){
  const {offsets,neighbors}=topology(skinCount,faces)
  const arches=[upper,lower].map(([first,count])=>({first,count,outline:new Float64Array(bins+1)}))
  const point=[0,0]
  // y and z with the turn of the jaw taken out.
  const level=(p,i,C,S)=>{point[0]=C*p[3*i+1]+S*p[3*i+2];point[1]=C*p[3*i+2]-S*p[3*i+1]}
  function read(arch,p,C,S){
    const {first,count,outline}=arch
    outline.fill(0)
    let middle=0,low=Infinity,high=-Infinity,front=-Infinity
    for(let i=first;i<first+count;i++){
      level(p,i,C,S);middle+=p[3*i]/count
      low=Math.min(low,point[0]);high=Math.max(high,point[0]);front=Math.max(front,point[1])
    }
    // The arch is read around a point between its last teeth.
    Object.assign(arch,{middle,low,high,z:front-.036})
    for(let i=first;i<first+count;i++){
      level(p,i,C,S)
      const x=p[3*i]-middle,z=point[1]-arch.z,at=(Math.atan2(x,z)/span+1)*bins/2,k=Math.round(at)
      if(k>=0&&k<=bins)outline[k]=Math.max(outline[k],Math.hypot(x,z))
    }
  }
  function radius({outline},angle){
    const at=(angle/span+1)*bins/2
    if(at<0||at>=bins)return 0
    const k=Math.floor(at),t=at-k
    return outline[k]&&outline[k+1]?outline[k]*(1-t)+outline[k+1]*t:0
  }
  const rows=arches.map((arch,n)=>{
    read(arch,base,1,0)
    const ids=[],keep=[]
    for(let i=0;i<skinCount;i++){
      const x=base[3*i]-arch.middle,y=base[3*i+1],z=base[3*i+2]-arch.z
      if(y<arch.low-.014||y>arch.high+.014)continue
      const angle=Math.atan2(x,z),r=radius(arch,angle),clear=Math.hypot(x,z)-r,front=drawn(!n,angle)
      if(!r||clear<=0||clear>.022)continue
      ids.push(i);keep.push(clear<front?clear:front+allowed(clear-front))
    }
    // Thicker flesh around never meets the teeth, but gives way with the skin beside it.
    const row=new Map(ids.map((i,k)=>[i,k])),touching=ids.length
    for(let ring=0,from=0;ring<reach/2;ring++)for(const end=ids.length;from<end;from++)
      for(const j of neighbors.subarray(offsets[ids[from]],offsets[ids[from]+1]))if(!row.has(j))row.set(j,ids.push(j)-1)
    const lists=ids.map(i=>[...new Set(neighbors.subarray(offsets[i],offsets[i+1]))]),starts=[0]
    for(const list of lists)starts.push(starts.at(-1)+list.length)
    const beside={starts:Uint32Array.from(starts),rows:Uint32Array.from(lists.flat(),j=>row.get(j)??ids.length)}
    return {ids:Uint32Array.from(ids),keep:Float32Array.from(keep),touching,beside,lift:new Float32Array(ids.length+1),next:new Float32Array(ids.length+1)}
  })
  // turn is the angle by which the jaw, with the lower arch, is open.
  return (p,turn)=>arches.forEach((arch,n)=>{
    const C=n?Math.cos(turn):1,S=n?Math.sin(turn):0,{ids,keep,touching,beside}=rows[n]
    let {lift,next}=rows[n],touched=false
    read(arch,p,C,S)
    lift.fill(0)
    for(let k=0;k<touching;k++){
      const i=ids[k]
      level(p,i,C,S)
      const x=p[3*i]-arch.middle,y=point[0],z=point[1]-arch.z,r=Math.hypot(x,z)
      const goal=radius(arch,Math.atan2(x,z))+keep[k]
      lift[k]=goal<=keep[k]||r>=goal?0:smooth(arch.low-.004,arch.low+.001,y)*smooth(arch.high+.004,arch.high-.001,y)*(goal-r)
      touched||=lift[k]>0
    }
    if(!touched)return
    const least=lift.slice(),{starts,rows:near}=beside
    for(let pass=0;pass<reach;pass++){
      for(let k=0;k<ids.length;k++){
        let sum=0
        for(let q=starts[k];q<starts[k+1];q++)sum+=lift[near[q]]
        next[k]=Math.max(least[k],sum/(starts[k+1]-starts[k]))
      }
      [lift,next]=[next,lift]
    }
    for(let k=0;k<ids.length;k++){
      if(!lift[k])continue
      const i=ids[k]
      level(p,i,C,S)
      const x=p[3*i]-arch.middle,z=point[1]-arch.z,w=lift[k]/Math.hypot(x,z)
      p[3*i]+=w*x
      p[3*i+1]-=S*w*z
      p[3*i+2]+=C*w*z
    }
  })
}
