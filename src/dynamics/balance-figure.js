// Rest landmarks only. X left, Y up, Z forward (m). Segment mass
// fractions and transverse radii follow Winter, table 4.1; the trunk
// is a rectangular lamina and the head joint approximates ear level.
import {clamp} from '../math/mesh.js'

const sub=(a,b)=>a.map((x,i)=>x-b[i])
const add=(a,b)=>a.map((x,i)=>x+b[i])
const mul=(a,k)=>a.map(x=>x*k)
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const norm=a=>Math.hypot(...a)
const unit=a=>mul(a,1/Math.max(1e-9,norm(a)))

export function balanceFit(body,rest){
  const at=name=>{
    const k=3*body.jointNames.indexOf(name)
    if(k<0||k+3>rest.joints.length)throw Error('Balance needs a complete fitted skeleton.')
    const p=Array.from(rest.joints.slice(k,k+3))
    if(!p.every(Number.isFinite))throw Error('Non-finite joint: '+name)
    return p
  }
  const midpoint=name=>mul(add(at(name+'_l'),at(name+'_r')),.5)
  const distance=(a,b)=>norm(sub(a,b))
  const hip=midpoint('thigh'),shoulder=midpoint('upperarm')
  const up=unit(sub(shoulder,hip)),width=sub(at('upperarm_l'),at('upperarm_r'))
  const front=unit(cross(width,up)),left=cross(up,front)
  if(!(norm(left)>.99))throw Error('Unusable torso landmarks.')
  const link=(fraction,k,length)=>({fraction,r:k*length})
  const links=[link(.497,1/Math.sqrt(12),distance(hip,shoulder)),
    link(.081,.495,distance(at('neck_01'),at('head')))]
  const spineBase=body.jointNames.includes('spine_01')?at('spine_01'):hip
  // The low lumbar joint is carried by the pelvis. The neck does not
  // lie on the line through the two shoulder joints on a fitted rig.
  const local=p=>[left,up,front].map(a=>a.reduce((s,x,i)=>s+x*p[i],0))
  const sides=['l','r'].map(s=>{
    const p=k=>at(k+'_'+s)
    const length=(a,b)=>distance(p(a),p(b))
    links.push(link(.028,.322,length('upperarm','lowerarm')),
      link(.016,.303,length('lowerarm','hand')),link(.006,.297,length('hand','middle_01')),
      link(.100,.323,length('thigh','calf')),link(.0465,.302,length('calf','foot')),
      link(.0145,.475,length('foot','ball')))
    const foot=p('foot'),ball=p('ball')
    const toe=Math.hypot(foot[0]-ball[0],foot[2]-ball[2])
    if(toe<=.02)throw Error('Unusable foot landmarks.')
    // A raised heel still has the toe pads in front of the ball. Use
    // the fitted sole, not a support boundary at the metatarsal joint.
    const mesh=rest.positions
    let tip=0
    for(let k=0;k<mesh?.length;k+=3){
      if(mesh[k]*foot[0]<=0||mesh[k+1]>.15*toe)continue
      const x=mesh[k]-foot[0],z=mesh[k+2]-foot[2]
      tip=Math.max(tip,(x*(ball[0]-foot[0])+z*(ball[2]-foot[2]))/toe)
    }
    const distal=tip?clamp(.95*tip,1.06*toe,1.55*toe):1.42*toe
    return {femur:length('thigh','calf'),shin:length('calf','foot'),
      upper:length('upperarm','lowerarm'),lower:length('lowerarm','hand'),hand:length('hand','middle_01'),
      toe,distal,sole:foot[1],base:ball[1],heel:toe*.34,width:toe*.285}
  })
  const leg=Math.min(...sides.map(t=>t.femur+t.shin))
  if(!(leg>.2&&links.every(t=>t.r>1e-6)&&sides.every(t=>t.sole>t.base&&t.base>=-.01)))throw Error('Unusable foot landmarks.')
  return {sides,leg,halfHip:distance(at('thigh_l'),at('thigh_r'))*.5,
    shoulder:norm(width)*.5,radius:norm(width)/Math.sqrt(12),base:sub(spineBase,hip),
    spine:local(sub(shoulder,spineBase)),neck:local(sub(at('neck_01'),shoulder)),
    head:sub(at('head'),at('neck_01')),
    links}
}
