import {moveInArena} from './play-collision.js'
// Preview-only keyboard movement. No changes to project data or authored pose.
export const movementKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'])
const TAU=2*Math.PI,clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
export function sandboxState(){
  const keys=new Set()
  const state={x:0,z:0,y:0,heading:0,phase:0,weight:0,running:false,vx:0,vz:0,vy:0}
  let jump=false,arenaSize=20,obstacles=()=>[]
  function environment(size,boxes){arenaSize=size;obstacles=boxes}
  function reset(){keys.clear();jump=false;Object.assign(state,{x:0,z:0,y:0,heading:0,phase:0,weight:0,running:false,vx:0,vz:0,vy:0})}
  function clear(){keys.clear();jump=false}
  function press(code,down){
    if(!movementKeys.has(code))return false
    if(down){if(code==='Space'&&!keys.has(code))jump=true;keys.add(code)}else keys.delete(code)
    return true
  }
  function advance(dt,cameraHeading=0){
    dt=clamp(Number.isFinite(dt)?dt:0,0,.30)
    if(!Number.isFinite(cameraHeading))cameraHeading=0
    let x=+keys.has('KeyA')-+keys.has('KeyD'),z=+keys.has('KeyW')-+keys.has('KeyS')
    const moving=Math.hypot(x,z)
    if(moving){x/=moving;z/=moving}
    const s=Math.sin(cameraHeading),c=Math.cos(cameraHeading)
    const wx=x*c+z*s,wz=z*c-x*s
    state.running=!!moving&&(keys.has('ShiftLeft')||keys.has('ShiftRight'))
    const speed=state.running?2.8:1.25,blend=1-Math.exp(-dt*10)
    state.vx+=(wx*speed-state.vx)*blend;state.vz+=(wz*speed-state.vz)*blend
    if(moving)state.heading=wrap(state.heading+wrap(Math.atan2(wx,wz)-state.heading)*blend)
    // Bounded flat preview arena, not a collision/navigation system.
    const {x:nx,z:nz}=moveInArena(state,state.vx*dt,state.vz*dt,arenaSize,obstacles())
    const distance=Math.hypot(nx-state.x,nz-state.z)
    state.x=nx;state.z=nz
    state.weight+=((moving&&distance>1e-5?1:0)-state.weight)*blend
    state.phase=(state.phase+TAU*distance/(state.running?1.25:.85))%TAU
    if(jump&&state.y===0){state.vy=3.4;state.y=.001}
    jump=false
    if(state.y>0){state.y+=state.vy*dt-4.9*dt*dt;state.vy-=9.8*dt;if(state.y<=0){state.y=0;state.vy=0}}
    return state
  }
  function step(dt,cameraHeading=0){
    const elapsed=clamp(Number.isFinite(dt)?dt:0,0,.30)
    const steps=Math.max(1,Math.ceil(elapsed/(1/60)))
    for(let i=0;i<steps;i++)advance(elapsed/steps,cameraHeading)
    return state
  }
  return {state,press,step,clear,reset,environment}
}
