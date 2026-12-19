// Lightweight horizontal character-vs-static-box collision, in metres.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
function penetration(x,z,b,r){
  const a=b.minX-r,c=b.maxX+r,d=b.minZ-r,e=b.maxZ+r
  if(x<=a||x>=c||z<=d||z>=e)return 0
  return Math.min(x-a,c-x,z-d,e-z)
}
export function moveInArena(state,dx,dz,size,boxes=[],radius=.23){
  const limit=Math.max(0,size/2-radius)
  let x=clamp(state.x,-limit,limit),z=clamp(state.z,-limit,limit)
  const active=boxes.filter(b=>b.maxY>state.y+.04&&b.minY<state.y+1.65)
  const allowed=(nx,nz)=>active.every(b=>penetration(nx,nz,b,radius)<=penetration(x,z,b,radius))
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.08))
  for(let i=0;i<steps;i++){
    const nx=clamp(x+dx/steps,-limit,limit),nz=clamp(z+dz/steps,-limit,limit)
    if(allowed(nx,z))x=nx
    if(allowed(x,nz))z=nz
  }
  return {x,z}
}
