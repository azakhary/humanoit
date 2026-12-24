// Lids that close over the actual eyeball, whatever a fit did to either.
import {Matrix3,Vector3} from 'three'
import {smooth} from '../../math/mesh.js'
import {sat} from '../../portrait/surface.js'
import {channelIndex,channels,sides} from './channels.js'
import {layout} from './layout.js'
import {block,corneaRadius,rims} from './places.js'

const H=layout.head

// A closing lid takes over from every other edit of the opening.
export function lidShare(n,raw){
  const name=channels[n]
  if(!name.startsWith('eye')||name.startsWith('eyeBlink'))return 1
  const blink=sat(raw[channelIndex['eyeBlink'+name.at(-1)]])
  return name.startsWith('eyeCheekRaise')||name.startsWith('eyeSquint')?1-.6*blink:1-blink
}

export function createLids(data,{base,ref,place,pair,fields}){
  // One entry per lid vertex: how much of the lid's travel it takes, and where
  // along the opening it lies.
  const lids=sides.map((side,h)=>{
    const at=h?pair:place,[upper,lower]=rims.map(row=>row.map(at))
    const closed=fields[channelIndex['eyeBlink'+side]],row=new Map(Array.from(closed.ids,(i,k)=>[i,k]))
    const step=(i,c)=>row.has(i)?closed.rows[3*row.get(i)+c]:0
    const members=[]
    const along=(line,i,x=Math.abs(base[3*i]))=>{
      let k=1
      while(k<line.length-1&&Math.abs(base[3*line[k]])<x)k++
      const a=Math.abs(base[3*line[k-1]]),b=Math.abs(base[3*line[k]])
      return {k,t:sat((x-a)/Math.max(1e-6,b-a))}
    }
    for(const i of closed.ids){
      if(i>=H)continue
      const {k,t}=along(upper,i)
      const full=Math.hypot(...[0,1,2].map(c=>step(upper[k-1],c)*(1-t)+step(upper[k],c)*t))
      const own=Math.hypot(step(i,0),step(i,1),step(i,2))
      // From the lower rim, which stays, to the upper one, which does all of the way.
      const low=along(lower,i),height=(line,at)=>ref[3*line[at.k-1]+1]*(1-at.t)+ref[3*line[at.k]+1]*at.t
      const rise=(ref[3*i+1]-height(lower,low))/Math.max(.5,height(upper,{k,t})-height(lower,low))
      members.push({i,k,t,w:full<1e-4?0:sat(own/full)*smooth(.15,.75,rise)})
    }
    // Skin close enough to the eyeball to have to pass over it.
    const near=[]
    for(let i=0;i<H;i++){
      const x=Math.abs(ref[3*i]),y=ref[3*i+1],z=ref[3*i+2]
      if((h?-1:1)*ref[3*i]>0&&((x-32)/20)**2+((y-8)/14)**2<1&&z>88)near.push(i)
    }
    for(const i of [...upper,...lower])if(!near.includes(i))near.push(i)
    // The channels that reach these lids, with the row of each vertex.
    const channelsHere=channels.flatMap((_,n)=>near.some(i=>fields[n].ids.includes(i))?[n]:[])
    const rows=new Map(channelsHere.map(n=>{
      const at=new Int32Array(H).fill(-1)
      fields[n].ids.forEach((i,k)=>{if(i<H)at[i]=k})
      return [n,{row:at}]
    }))
    // The skin between the lashes and the brow, with its place on the way.
    const plate=data.lidColumns.flatMap((line,column,{length})=>{
      const ids=line.map(at),top=ids.length-1,w=smooth(-1.5,3,column)*smooth(length+.5,length-4,column)
      return ids.slice(1,top).map((i,k)=>({i,lash:ids[0],brow:ids[top],t:smooth(0,1,(k+1)/top),w}))
    })
    return {side,upper,lower,step,members,plate,rows,channels:channelsHere,near:Uint32Array.from(near),plain:new Float32Array(3*layout.count),blink:channelIndex['eyeBlink'+side],
      // A closing lid also slides along the opening, so its rim meets the lower one there.
      match:upper.map(i=>along(lower,i,Math.abs(base[3*i]+step(i,0)))),from:h?layout.right:layout.left}
  })

  // Neutral geometry of an eyeball: its centre, radius and the rise of the cornea.
  const v=new Vector3(),ahead=new Vector3(0,0,1)
  // The published eyeball is its inside followed by its outside.
  const inside=block.leftEye[0][1]
  // Its vertices crowd around the pupil. These shares of them add up to the point it
  // turns about, on any eyeball that was moved, turned or stretched as a whole.
  function centring(from,joint){
    const points=Array.from({length:inside},(_,k)=>new Vector3().fromArray(base,3*(from+k)))
    const mean=points.reduce((a,p)=>a.add(p),new Vector3()).divideScalar(inside)
    const spread=new Array(9).fill(0)
    for(const p of points){
      const d=p.sub(mean).toArray()
      for(let r=0;r<3;r++)for(let c=0;c<3;c++)spread[3*r+c]+=d[r]*d[c]
    }
    const pull=new Vector3().fromArray(data.templateJoints,3*data.jointNames.indexOf(joint)).sub(mean)
      .applyMatrix3(new Matrix3().fromArray(spread).invert())
    return points.map(d=>1/inside+pull.dot(d))
  }
  function globe(neutral,{from,shares}){
    const n=layout.eye,start=from+inside,centre=new Vector3()
    shares.forEach((w,k)=>centre.addScaledVector(v.fromArray(neutral,3*(from+k)),w))
    const radii=[]
    for(let i=start;i<from+n;i++)radii.push(v.fromArray(neutral,3*i).distanceTo(centre))
    radii.sort((a,b)=>a-b)
    return {centre,radius:radii[radii.length>>1],peak:radii.at(-1)}
  }

  for(const lid of lids){
    lid.shares=centring(lid.from,lid.side==='L'?'left_eye':'right_eye')
    lid.globe=globe(base,lid)
    // Skin that lies off the eyeball at rest never sinks into the cornea as that turns under it.
    lid.least=Array.from(lid.near,i=>{
      v.fromArray(base,3*i).sub(lid.globe.centre)
      return Math.max(0,Math.min(.0007,.7*(v.length()-surface(lid.globe,v,ahead))))
    })
  }

  const missing=(lid,p,b,n)=>{
    const i=lid.upper[n],{k,t}=lid.match[n],a=lid.lower[k-1],c=lid.lower[k]
    return [0,1,2].map(axis=>p[3*a+axis]*(1-t)+p[3*c+axis]*t-(p[3*i+axis]+(1-b)*lid.step(i,axis)))
  }
  // The published lids slide over the published eyeball and meet. On a fitted face
  // they keep to the same way: standing in for what the fit changed, each point of
  // the upper rim ends as near to the lower one as in a blink of the template, whatever
  // a squint or a smile does to either lid, and skin stays as far off the eyeball as on
  // the template. plain is the template in this pose.
  function closeLid(lid,neutral,out,raw,look){
    const b=sat(raw[lid.blink]),{plain}=lid
    for(const i of lid.near)for(let c=0;c<3;c++)plain[3*i+c]=base[3*i+c]
    for(const n of lid.channels)if(raw[n]){
      const {row}=lid.rows.get(n),{rows}=fields[n],w=lidShare(n,raw)*raw[n]
      for(const i of lid.near){
        const k=row[i]
        if(k>=0)for(let c=0;c<3;c++)plain[3*i+c]+=w*rows[3*k+c]
      }
    }
    if(b>0){
      // The plate and fold of this person's lid unroll into the shut lid of the template.
      for(const {i,lash,brow,t,w} of lid.plate)for(let c=0;c<3;c++){
        const own=j=>neutral[3*j+c]-base[3*j+c]
        out[3*i+c]+=b*w*(own(lash)*(1-t)+own(brow)*t-own(i))
      }
      const miss=lid.upper.map((_,n)=>{
        const now=missing(lid,out,b,n),{k,t}=lid.match[n],a=lid.lower[k-1],d=lid.lower[k],i=lid.upper[n]
        const rim=(j,c)=>base[3*j+c]+b*lid.step(j,c)
        return now.map((v,c)=>v-(rim(a,c)*(1-t)+rim(d,c)*t-base[3*i+c]-lid.step(i,c)))
      })
      for(const {i,k,t,w} of lid.members)for(let c=0;c<3;c++)out[3*i+c]+=b*w*(miss[k-1][c]*(1-t)+miss[k][c]*t)
    }
    const own=lid.globe,eye=globe(neutral,lid),at=eye.centre
    lid.near.forEach((i,n)=>{
      v.fromArray(plain,3*i).sub(own.centre)
      const clear=Math.max(lid.least[n],v.length()-surface(own,v,look))
      if(clear<=0)return
      v.fromArray(out,3*i).sub(at)
      const d=v.length(),least=surface(eye,v,look)+Math.min(clear,.0012)
      if(d<least)v.multiplyScalar(least/d).add(at).toArray(out,3*i)
    })
  }
  // Distance from the centre of an eyeball to its surface. The cornea rises around
  // the line of sight.
  function surface({radius,peak},ray,look){
    const along=ray.dot(look)/ray.length()
    if(along<=0)return radius
    const off=radius*radius*(1-along*along)/(corneaRadius*corneaRadius)
    return radius+(peak-radius)*Math.max(0,1-off)**2
  }
  // look holds the line of sight of the left and the right eye.
  return (neutral,out,raw,look)=>lids.forEach((lid,h)=>closeLid(lid,neutral,out,raw,look[h]))
}
