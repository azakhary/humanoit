// Expressions of the GNM head: the published actions added up on the fitted face,
// a jaw that turns about its hinge with the lower teeth and tongue, lids that close
// over the actual eyeball and lips that never pass through each other.
// Positions are metres in the frame of the resting body.
import {Quaternion,Vector3} from 'three'
import {smooth} from '../../math/mesh.js'
import {sat} from '../../portrait/surface.js'
import {channelIndex as index,channels,sides} from './channels.js'
import {createLids,lidShare} from './closing-lids.js'
import {createLips} from './closing-lips.js'
import {bell,createFields} from './fields.js'
import {layout} from './layout.js'
import {block} from './places.js'
import {createTeethRest} from './arch.js'

const {head:H,left:TEETH_END}=layout
// Full travel of the look channels, in degrees, as assumed in gaze-target.js.
const travel={side:40,up:30,down:40}

export function createExpression(db,data,faces){
  const own=createFields(db,data),{base,ref,fields,add,share,browRest}=own
  const closeLids=createLids(data,own),closeLips=createLips(own)

  // The published jaw drop turns the lower teeth as one body. Split the skin into
  // the share that turns with them and what is left, so a half-open jaw lies on
  // the same arc and other expressions of the lower lip turn with it.
  const drop=fields[index.jawOpen]
  const jaw=(()=>{
    const row=new Map(Array.from(drop.ids,(i,k)=>[i,k]))
    const teeth=Array.from({length:block.lowerTeeth[1]},(_,k)=>H+k)
    let sum=[0,0,0,0,0,0]
    // In the plane of the turn: centre, then the angle that fits best.
    const n=teeth.length,at=i=>[base[3*i+1],base[3*i+2]],to=i=>{const k=row.get(i);return at(i).map((v,c)=>v+drop.rows[3*k+1+c])}
    for(const i of teeth){const [a,b]=at(i),[c,d]=to(i);sum=sum.map((v,k)=>v+[a,b,c,d,0,0][k]/n)}
    let cos=0,sin=0
    for(const i of teeth){
      const [a,b]=at(i).map((v,k)=>v-sum[k]),[c,d]=to(i).map((v,k)=>v-sum[2+k])
      cos+=a*c+b*d;sin+=a*d-b*c
    }
    const angle=Math.atan2(sin,cos),C=Math.cos(angle),S=Math.sin(angle)
    // Fixed point of y' = C y - S z + t, z' = S y + C z + u.
    const t=sum[2]-C*sum[0]+S*sum[1],u=sum[3]-S*sum[0]-C*sum[1],det=(1-C)**2+S*S
    const pivot=[((1-C)*t-S*u)/det,(S*t+(1-C)*u)/det]
    const ids=[],hold=[],rest=[]
    for(const i of drop.ids){
      const y=base[3*i+1]-pivot[0],z=base[3*i+2]-pivot[1],k=3*row.get(i)
      const dy=C*y-S*z-y,dz=S*y+C*z-z
      const lower=i>=H&&i<H+block.lowerTeeth[1]
      const w=lower?1:sat((drop.rows[k+1]*dy+drop.rows[k+2]*dz)/(dy*dy+dz*dz))
      ids.push(i);hold.push(w)
      rest.push(...(lower?[0,0,0]:[drop.rows[k],drop.rows[k+1]-w*dy,drop.rows[k+2]-w*dz]))
    }
    return {angle,pivot,ids:Uint32Array.from(ids),hold:Float32Array.from(hold),rows:Float32Array.from(rest),teeth}
  })()

  // The published tongue keeps its flat shape against the palate when the jaw drops.
  // A loose one rounds up at the front and sinks at the back.
  const tongue=(()=>{
    const first=H+block.lowerTeeth[1],ids=Array.from({length:block.tongue[1]},(_,k)=>first+k),at=(i,c)=>base[3*i+c]
    return ids.map(i=>{
      let low=Infinity,high=-Infinity
      for(const j of ids)if(Math.hypot(at(j,0)-at(i,0),at(j,2)-at(i,2))<.004){low=Math.min(low,at(j,1));high=Math.max(high,at(j,1))}
      const up=sat((at(i,1)-low)/Math.max(.002,high-low)),front=smooth(.066,.122,at(i,2)),across=at(i,0)/.021
      return {i,rise:.0052*up*Math.max(0,1-across*across)*bell(front-.62,.34),sink:.0095*smooth(.72,.05,front)}
    })
  })()
  // The lower lip lags behind a dropping jaw and keeps most of its teeth covered.
  const lowerLipSkin=[]
  for(let i=0;i<H;i++){
    const x=Math.abs(ref[3*i]),y=ref[3*i+1],z=ref[3*i+2]
    const w=share('lower',i)*smooth(29,13,x)*smooth(-100,-74,y)*smooth(88,104,z)
    if(w>.002&&y<-50)lowerLipSkin.push({i,rise:.0038*w})
  }
  function relaxMouth(out,open){
    const loose=smooth(.04,.4,open),lag=smooth(.02,.55,open)
    for(const {i,rise,sink} of tongue)out[3*i+1]+=loose*rise-open*sink
    for(const {i,rise} of lowerLipSkin)out[3*i+1]+=lag*rise
  }

  const dir=new Vector3(),euler=new Quaternion()
  function gaze(raw){
    return sides.map(side=>{
      const get=name=>sat(raw[index['eyeLook'+name+side]])
      // Positive yaw turns toward the character's left.
      const yaw=(get('Left')-get('Right'))*travel.side*Math.PI/180
      const pitch=(get('Down')*travel.down-get('Up')*travel.up)*Math.PI/180
      return new Quaternion().setFromAxisAngle(dir.set(0,1,0),yaw).multiply(euler.setFromAxisAngle(dir.set(1,0,0),pitch))
    })
  }

  const upperTeeth=H+block.lowerTeeth[1]+block.tongue[1]
  const restOnTeeth=createTeethRest(base,H,faces,{lower:[H,block.lowerTeeth[1]],upper:[upperTeeth,TEETH_END-upperTeeth]})

  // A smile lifts the cheeks and narrows the eyes from below. It shares that way with
  // the channels of the eyes, so together they never go further than it.
  const smiling=.45
  function withSmile(raw){
    const out=Float32Array.from(raw)
    for(const side of sides){
      const pull=smiling*sat(raw[index['mouthCornerPull'+side]])
      if(pull)for(const name of ['eyeCheekRaise','eyeLowerLidUp']){
        const n=index[name+side]
        out[n]=Math.max(out[n],1-(1-sat(out[n]))*(1-pull))
      }
    }
    return out
  }

  // neutral is the fitted face of the resting body, seal a lip seal from 0 to 1.
  // path says how this jaw moves: where its hinge was set, and how much further than
  // usual it glides as it opens and as it goes sideways, from -1 to 1.
  function pose(neutral,given,{seal=0,path}={},out=new Float32Array(neutral.length)){
    const raw=withSmile(given)
    out.set(neutral)
    for(let n=0;n<channels.length;n++){
      const w=raw[n]
      if(!w||n===index.jawOpen)continue
      const glide=path&&(n===index.jawLeft||n===index.jawRight)?1+.5*path.side:1
      add(out,fields[n],w*lidShare(n,raw)*glide)
    }
    const open=raw[index.jawOpen]
    if(open){
      const angle=jaw.angle*open,C=Math.cos(angle)-1,S=Math.sin(angle)
      // The hinge follows a jaw that the shape tools have moved.
      let py=jaw.pivot[0],pz=jaw.pivot[1],n=0,my=0,mz=0
      for(const i of jaw.teeth){my+=neutral[3*i+1]-base[3*i+1];mz+=neutral[3*i+2]-base[3*i+2];n++}
      py+=my/n+(path?.hinge[0]??0);pz+=mz/n+(path?.hinge[1]??0)
      const slide=.5*(path?.opening??0)*open*open
      for(let k=0;k<jaw.ids.length;k++){
        const i=3*jaw.ids[k],w=jaw.hold[k],y=out[i+1]-py,z=out[i+2]-pz
        out[i]+=open*jaw.rows[3*k]
        out[i+1]+=w*(C*y-S*z-.003*slide)+open*jaw.rows[3*k+1]
        out[i+2]+=w*(S*y+C*z+.009*slide)+open*jaw.rows[3*k+2]
      }
      relaxMouth(out,open)
    }
    const eyes=gaze(raw)
    closeLids(neutral,out,raw,eyes.map(turn=>new Vector3(0,0,1).applyQuaternion(turn)))
    if(seal||raw.some(Boolean))closeLips(neutral,out,raw,seal,open)
    restOnTeeth(out,jaw.angle*open)
    return {positions:out,eyes}
  }
  return {pose,browRest,index,fields}
}
