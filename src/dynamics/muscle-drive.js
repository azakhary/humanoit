// Forward, muscle-driven preview. Like the renderer, one instance owns
// mutable buffers. Keep separate instances for independent trials; copy
// a time sample before advancing if history is needed.
import {clamp} from '../math/mesh.js'
import {vector} from './muscle-body.js'
import {createPlant,sense,disturb,propagate,checkExcitation} from './muscle-plant.js'
import {stanceBrain,neutral,movingStart,reflex} from './muscle-control.js'

export const balanceStep=1/120

function settings(fit,options,mass,cargo){
  const mode=options.mode??'stand'
  if(!['stand','walk','run','raise'].includes(mode))throw RangeError('Unknown balance command')
  const walk=mode==='walk',run=mode==='run',scale=fit.leg/.81
  const speed=run?clamp(options.speed??2.48,1.9,2.85):walk?clamp(options.speed??1.13,.65,1.35):0
  // Shorter legs need quicker support exchanges at the same speed.
  const period=run?.324:walk?.51*Math.sqrt(1.13/speed)*Math.sqrt(fit.leg/.811):0
  const inclination=cargo.kg*cargo.front/((mass+cargo.kg)*.32*scale)
  const tilt=(run?.23:walk?.11:.065)-clamp(inclination,-.45,.45)
  return {mode,scale,period,speed,v:speed,tilt}
}

// Max activation per group. This is a schematic overlay on the fitted
// surface, not a second solve, tissue pressure or a predicted EMG.
export function legActivity(state){
  return state.body.units.map(units=>{
    const q=[0,0,0,0]
    for(const {name,activity} of units){
      if(name==='vasti'||name==='rectus')q[0]=Math.max(q[0],activity)
      if(name==='hamstrings'||name==='bicepsShort')q[1]=Math.max(q[1],activity)
      if(name==='medial'||name==='lateral'||name==='soleus')q[2]=Math.max(q[2],activity)
      if(name==='anterior')q[3]=activity
    }
    return q
  })
}

// Block only motor commands. The physical state, phase, passive
// tension and unblocked motor units continue evolving normally.
export function setLegCut(s,group=null){
  const names=group==='calf'?['medial','lateral','soleus']:
    group==='quads'?['vasti','rectus']:group==='shin'?['anterior']:null
  if(!names&&group!==null&&group!=='legs')throw RangeError('Unknown motor group')
  s.cut=group
  s.silent=s.body.muscles.filter(m=>names?m.side===1&&names.includes(m.name):
    group==='legs'&&m.i!==s.body.legs[m.side].arm.id).map(m=>m.index)
}

// Forward kinematics only. Nothing below this boundary feeds the controller.
// Share joint positions with the plant rather than solving a second skeleton.
function bindFrame(b){
  const [left,up,front]=b.trunk.axes
  const legs=b.legs.map(l=>({
    thigh:l.hip.p,knee:l.knee.p,ankle:l.ankle.p,ball:l.toe.p,
    upper:l.hip.axes,lower:l.knee.axes,foot:l.foot.axes,toes:l.toe.axes
  }))
  const arms=b.legs.map(l=>({shoulder:l.arm.p,elbow:l.elbow.p,hand:l.wrist.p}))
  const figure={left,up,front,gaze:{left,up},hip:b.base.p,neck:b.markers.neck.p,
    head:b.markers.head.p,payload:b.payload.p,legs,arms,angles:vector(),axes:b.trunk.axes}
  const feet=b.legs.map(()=>({force:vector()}))
  return {body:b,c:b.com,v:b.velocity,H:b.H,figure,task:{feet:[{},{}]},
    lift:{},support:{feet,force:vector(),cop:vector()},motors:b.units.map(units=>({achilles:0,
      fibres:units.filter(m=>m.ankle).map(unit=>({unit}))}))}
}

function readout(s){
  const {body:b,figure,task,brain,lift}=s
  const {q}=b
  figure.angles[0]=q[5];figure.angles[1]=q[3];figure.angles[2]=q[4]
  task.yaw=q[3]
  for(let i=0;i<2;i++){
    const l=b.legs[i],out=figure.legs[i],foot=task.feet[i]
    const [heel,outer]=l.pads
    out.heel=.5*(heel.p[1]+outer.p[1])
    out.flex=q[l.knee.id];out.angle=q[l.ankle.id]
    foot.pitch=Math.atan2(-l.foot.axes[2][1],l.foot.axes[1][1])
    foot.x=l.ankle.p[0];foot.z=l.ankle.p[2]
    foot.lift=Infinity
    for(const p of l.pads)foot.lift=Math.min(foot.lift,Math.max(0,p.p[1]))
    const m=s.motors[i]
    m.achilles=0
    for(const f of m.fibres){
      const u=f.unit
      f.activation=u.activity;f.ratio=u.fibre/u.l0
      f.strain=u.extension/u.tendon;f.extension=u.extension
      if(u.r>0)m.achilles+=u.force
    }
  }
  lift.angle=.5*(task.feet[0].pitch+task.feet[1].pitch)
  lift.stage=brain?.stage??'open loop'
  s.recovery=!!brain?.recovery
  s.steps=brain?.steps;s.stance=brain?.stance
  s.air=!!s.count&&!s.support.force[1]
  return s
}

export function startBalance(fit,options={}){
  for(const key of ['mass','friction','strength','speed','substeps','carriedMass','carrySide','carryForward','carryHeight']){
    if(options[key]!=null&&!Number.isFinite(options[key]))throw RangeError('Invalid '+key)
  }
  const mass=clamp(options.mass??70,35,140)
  // The editor uses centimetres relative to the pelvis. The plant uses metres.
  const cargo={kg:clamp(options.carriedMass??0,0,60),
    front:.01*clamp(options.carryForward??20,-60,60),side:.01*clamp(options.carrySide??0,-60,60),
    height:.01*clamp(options.carryHeight??30,-30,90)}
  const gait=settings(fit,options,mass,cargo)
  const strength=clamp(options.strength??1,0,2),friction=clamp(options.friction??.7,0,1.5)
  const body=createPlant(fit,mass,cargo,{mode:gait.mode,strength,friction})
  const brain=stanceBrain(body,gait)
  if(gait.speed)movingStart(body,brain)
  else neutral(body,gait.tilt)
  sense(body)
  const substeps=clamp(Math.round(options.substeps??2),2,8),dt=balanceStep/substeps
  // A single initial condition part-way through stance, not a pose clip.
  // Initialise tonic activity once. Later only the activation ODE changes it.
  const first=reflex(body,brain,dt)
  for(const m of body.muscles)m.activity=first[m.index]=brain.n.goal[m.index]
  const inputs=Array.from({length:substeps},()=>vector(first.length))
  return readout({...bindFrame(body),brain,gait,friction,strength,substeps,dt,inputs,
    time:0,count:0,enabled:true,cut:null,silent:[]})
}

// A replay deliberately has no feedback and no phase, step counter or
// other controller telemetry. Reject an incomplete tick before mutating
// the state. Record s.inputs by value, one vector per physical substep.
export function replayTick(s,commands,disturbance){
  if(commands?.length!==s.substeps)throw RangeError('Missing excitation samples')
  for(let k=0;k<s.substeps;k++)checkExcitation(s.body,commands[k])
  return advance(s,disturbance,commands)
}

// A physical disturbance changes momentum exactly once. The optional
// neural cut is upstream of the activation dynamics: residual force and
// stored tendon energy are not erased when the command goes to zero.
export function balanceTick(s,disturbance){
  if(!s.brain)throw Error('An open-loop trial needs recorded signals')
  return advance(s,disturbance)
}

function advance(s,disturbance,commands){
  if(s.failed)return s
  const {body:b,brain,support,dt,inputs,substeps}=s
  if(disturbance)disturb(b,disturbance)
  if(commands)s.brain=null
  const {force,cop,feet}=support
  force.fill(0);cop.fill(0)
  for(const foot of feet)foot.force.fill(0)
  for(let k=0;k<substeps;k++){
    const u=inputs[k]
    const signal=commands?commands[k]:k||s.count?reflex(b,brain,dt):brain.n.u
    if(!s.enabled)u.fill(0)
    else{
      u.set(signal)
      for(const i of s.silent)u[i]=0
    }
    propagate(b,u,dt)
    // Report the mean reaction over the entire display tick. A sample
    // at only the final instant would miss short touchdown impulses.
    for(let i=0;i<2;i++)for(const pad of b.legs[i].pads){
      const load=pad.force[1]/substeps
      for(let j=0;j<3;j++){
        const f=pad.force[j]/substeps
        force[j]+=f;feet[i].force[j]+=f
        cop[j]+=load*pad.location[j]
      }
    }
  }
  if(force[1])for(let k=0;k<3;k++)cop[k]/=force[1]
  s.time=++s.count*balanceStep
  const {q}=b
  if(!(q[1]>b.fit.leg*.58))s.failed='height'
  else if(Math.abs(q[4])>.88||Math.abs(q[5])>1||Math.abs(q[3])>1.35)s.failed='tilt'
  return readout(s)
}
