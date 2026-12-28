import {clamp} from '../math/mesh.js'
import {calfSolid} from './calf-solid.js'
import {tissueActivity} from './tissue-activity.js'

// A pose gives us recruitment cues even if it has no fibre solve. In
// that case the strain is a visual estimate, not a measurement of EMG.
function contraction({drive:d,muscle}){
  if(muscle){
    const input=tissueActivity(muscle)
    input.activation[5]=d.lateral
    input.strain[5]=.24*d.lateral
    return input
  }
  const activation=new Float64Array(8)
  activation.set([d.medial??d.gastro,d.lateralHead??d.gastro,d.soleus,d.anterior,0,d.lateral])
  return {activation,strain:activation.map(x=>.24*x)}
}

const columns=['ankle','out','shaft','front']
const axes=['out','up','front']

// Apparent acceleration throughout the shank, in material coordinates.
// Quiet standing already includes gravity. Do not differentiate over a
// seek or a loop boundary. All history belongs to the frame, not the leg.
function advance(leg,field,state,space,motion,index,stiffness){
  const {settings:s,time}=motion
  const last=motion.previous?.[index]?.volume
  const elapsed=time-last?.time
  const dt=elapsed>0&&elapsed<=.12?elapsed:0
  // A point (x,y,z) rides ankle + x*out + y*shaft + z*front.
  // Differentiate these four columns, not just a point on the axis:
  // even with a stationary knee and ankle the shank can twist.
  const {ankle,out,up,front}=space
  const shaft=up.clone().multiplyScalar(space.length/leg.basis.length)
  const frame={ankle,out,up,front,shaft}
  const speeds=dt?new Float64Array(12):null
  const gravity=.0981*(s.gravity??100)
  const inertia=clamp((s.inertia??65)/65,0,1.6)*(s.legs??100)*(s.softness??100)*.0001
  const acceleration=new Float64Array(12)
  if(dt){
    // The two secant velocities live at the interval midpoints.
    // Resolve their difference at the shared key and divide by their
    // actual separation, not just the most recent interval.
    const rate=2*inertia/(last.dt+dt),dv=up.clone()
    for(let i=0;i<columns.length;i++){
      const key=columns[i],k=3*i
      dv.subVectors(frame[key],last.frame[key]).multiplyScalar(1/dt).toArray(speeds,k)
      if(!last.speeds)continue
      dv.x-=last.speeds[k];dv.y-=last.speeds[k+1];dv.z-=last.speeds[k+2]
      for(let j=0;j<3;j++)acceleration[k+j]=rate*dv.dot(last.frame[axes[j]])
    }
  }
  for(let j=0;j<3;j++){
    const key=axes[j]
    acceleration[j]+=inertia*gravity*(frame[key].y-leg.basis[key].y)
  }
  const elastic=stiffness*(.5+.005*(s.elasticity??100))
  const drag=8+.2*(s.damping??70)
  const result=field.advance(contraction(state),acceleration,dt,dt?last:null,elastic,drag,s.calfProbe)
  state.volume={...result,frame,speeds,dt,time}
  Object.assign(state.drive,result.drive)
}

export function volumeField(leg,padding=0){
  if(leg.volumeField===undefined)leg.volumeField=calfSolid({...leg,padding})??null
  return leg.volumeField
}

// Apply only the difference to the ordinary response: exchange its
// broad radial shape and scalar glide for the fitted vector field.
// Leave the artist's fine detail, pose and static contours untouched.
export function applyCalfVolume(leg,state,space,p,motion,index,gain,stiffness){
  const field=leg.volumeField
  if(!motion.undo&&motion.settings?.calfVolume&&(!motion.replay||!motion.previous?.[index]))
    advance(leg,field,state,space,motion,index,stiffness)
  if(state.drive.solid0==null)return
  const {out,up,front}=space
  const contact=state.volume?.cover.contact
  if(contact&&!motion.undo&&!motion.replay)contact.seated=gain*contact.center
  for(const q of leg.points){
    q.baseLift=q.lift
    q.dx=q.dy=q.dz=0
  }
  field.displace(state.drive)
  for(const q of leg.points){
    const r=q.lift-q.baseLift
    const x=q.dx+r*q.a,y=q.dy-(state.glide??0)*q.belly,z=q.dz+r*q.b
    q.lift=q.baseLift
    p[q.k]+=gain*(out.x*x+up.x*y+front.x*z)
    p[q.k+1]+=gain*(out.y*x+up.y*y+front.y*z)
    p[q.k+2]+=gain*(out.z*x+up.z*y+front.z*z)
  }
}
