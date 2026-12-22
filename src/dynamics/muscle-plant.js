import {articulatedBody,evaluate,size,vector,applyWrench,shapeMomentum,rootRates} from './muscle-body.js'
import {installMotors,muscleState,actuate,assemble,settle} from './muscle-motors.js'

// In-place Cholesky, reciprocals on the diagonal. One factorization for
// inertia, passive joint damping and all contact response columns.
export function factor(A,n=size){
  for(let i=0;i<n;i++){
    const row=i*n
    for(let j=0;j<=i;j++){
      const col=j*n
      let d=A[row+j]
      for(let k=0;k<j;k++)d-=A[row+k]*A[col+k]
      A[row+j]=i===j?1/Math.sqrt(d):d*A[col+j]
    }
  }
}
export function solve(A,v,n=size,offset=0){
  for(let i=0;i<n;i++){
    const row=i*n
    let x=v[offset+i]
    for(let k=0;k<i;k++)x-=A[row+k]*v[offset+k]
    v[offset+i]=x*A[row+i]
  }
  for(let i=n-1;i>=0;i--){
    let x=v[offset+i]
    for(let k=i+1;k<n;k++)x-=A[k*n+i]*v[offset+k]
    v[offset+i]=x*A[i*n+i]
  }
}
function product(a,k,b,l){
  let val=0
  for(let j=0;j<size;j++)val+=a[k+j]*b[l+j]
  return val
}
function react(v,K,x,y,z){
  for(let j=0;j<size;j++)v[j]+=x*K[j]+y*K[size+j]+z*K[2*size+j]
}

export function createPlant(fit,mass,cargo,options={}){
  const b=articulatedBody(fit,mass,cargo,options.mode)
  installMotors(b,options)
  const contacts=[]
  for(const l of b.legs)for(const p of l.pads){
    contacts.push(Object.assign(p,{K:vector(3*size),lambda:vector(),location:vector()}))
  }
  return Object.assign(b,{contacts,active:[],friction:options.friction??.7,ground:0,
    balance:vector(9),before:vector(size),A:vector(size*size),dv:vector(size),dt:0,time:0,work:0})
}
function sample(b){
  evaluate(b)
  muscleState(b)
}

// Initialise the momentum state from q and v once, or after a user kick.
export function sense(b){
  sample(b)
  b.balance.set(b.com);b.balance.set(b.velocity,3);b.balance.set(b.H,6)
}
const finite3=p=>p?.length===3&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Number.isFinite(p[2])
export function disturb(b,{impulse,point}){
  if(!finite3(impulse)||point!=null&&!finite3(point))throw RangeError('Invalid external impulse')
  const d=b.dv
  d.fill(0)
  applyWrench(b,point,impulse,d)
  b.A.set(b.M);factor(b.A);solve(b.A,d)
  for(let j=0;j<size;j++)b.v[j]+=d[j]
  sense(b)
}

function contact(b,dt){
  const {A,v,contacts,active,friction:mu}=b
  const hard=230000,loss=1200
  const compliance=1/(dt*(loss+dt*hard))
  active.length=0
  for(const p of contacts){
    p.location.set(p.p)
    const gap=p.p[1]-b.ground
    const {K,J,lambda}=p
    p.force.fill(0)
    if(gap>.002&&gap+dt*product(J,size,v,0)>.001){
      lambda.fill(0)
      continue
    }
    active.push(p)
    K.set(J)
    for(let j=0;j<3;j++)solve(A,K,size,j*size)
    p.bias=gap>0?gap/dt:gap*hard/(loss+hard*dt)
    p.y=1/(compliance+product(J,size,K,size))
    const a=product(J,0,K,0),d=product(J,2*size,K,2*size),c=product(J,0,K,2*size)
    const det=a*d-c*c
    p.xx=d/det;p.zz=a/det;p.xz=-c/det
    for(let k=0;k<3;k++)lambda[k]*=.84
    react(v,K,lambda[0],lambda[1],lambda[2])
  }
  // Unilateral, compliant normal contact. Tangential impulses must stay
  // in their local Coulomb disks even at a new support or a moving toe.
  for(let pass=0;pass<11;pass++){
    let change=0
    for(let k=0;k<active.length;k++){
      const p=active[pass%2?active.length-k-1:k]
      const {K,J,lambda:L}=p
      const y=Math.max(0,L[1]-p.y*(product(J,size,v,0)+p.bias+compliance*L[1]))
      const dy=y-L[1]
      if(dy)for(let j=0;j<size;j++)v[j]+=K[size+j]*dy
      const a=product(J,0,v,0),d=product(J,2*size,v,0)
      let x=L[0]-p.xx*a-p.xz*d,z=L[2]-p.xz*a-p.zz*d
      const r2=x*x+z*z,limit=y*mu
      if(r2>limit*limit){
        const ratio=limit/Math.sqrt(r2)
        x*=ratio;z*=ratio
      }
      const dx=x-L[0],dz=z-L[2]
      if(dx||dz)for(let j=0;j<size;j++)v[j]+=K[j]*dx+K[2*size+j]*dz
      change=Math.max(change,Math.abs(dy),Math.abs(dx),Math.abs(dz))
      L[0]=x;L[1]=y;L[2]=z
    }
    if(change<.00005)break
  }
  for(const p of active)for(let j=0;j<3;j++)p.force[j]=p.lambda[j]/dt
}

// Integrate the free base in momentum coordinates. In particular there
// is no source of angular momentum from changing the shape in flight.
// The only samples on this side of the boundary are actual pad impulses
// (not the support forecast), gravity and the incoming state.
function momentum(b,h){
  const {balance:t,total}=b
  let x=0,y=0,z=0
  for(const r of b.active){
    const {lambda:L,location:p}=r
    x+=L[0];y+=L[1];z+=L[2]
  }
  const dx=x/total,dy=y/total-9.81*h,dz=z/total
  const u=t[0]+h*(t[3]/2+dx/6),v=t[1]+h*(t[4]/2+dy/6),w=t[2]+h*(t[5]/2+dz/6)
  t[0]+=h*(t[3]+dx/2);t[1]+=h*(t[4]+dy/2);t[2]+=h*(t[5]+dz/2)
  t[3]+=dx;t[4]+=dy;t[5]+=dz
  for(const r of b.active){
    const {lambda:L,location:p}=r
    t[6]+=(p[1]-v)*L[2]-(p[2]-w)*L[1]
    t[7]+=(p[2]-w)*L[0]-(p[0]-u)*L[2]
    t[8]+=(p[0]-u)*L[1]-(p[1]-v)*L[0]
  }
}

// H = I_locked · omega + H_shape. This is not feedback: there is no
// provisional pelvis velocity to correct, just a 3x3 inertia solve.
function freeBase(b){
  const {balance:t,A,dv}=b
  shapeMomentum(b,A,dv)
  for(let i=0;i<3;i++)dv[i]=t[i+6]-dv[i]
  factor(A,3);solve(A,dv,3)
  rootRates(b,dv)
}

export function checkExcitation(b,u){
  if(u?.length!==b.muscles.length)throw RangeError('Invalid excitation count')
  for(let i=0;i<u.length;i++){
    if(!Number.isFinite(u[i])||u[i]<0||u[i]>1)throw RangeError('Invalid muscle excitation')
  }
}

// Free evolution. No controller or plans, including during contact.
// Call sense after initialising q, v; all subsequent steps refresh it.
export function propagate(b,u,dt){
  const {A,q,v,M,rhs,torque,passive,dv}=b
  checkExcitation(b,u)
  if(!Number.isFinite(dt)||!(dt>0&&dt<=1/60))throw RangeError('Invalid simulation interval')
  b.dt=dt
  b.before.set(v)
  actuate(b,u,dt)
  do{
    A.set(M)
    assemble(b,dt,A)
    for(let i=0;i<size;i++)dv[i]=dt*(rhs[i]+passive[i]+torque[i]-dt*b.elastic[i]*b.before[i])
    factor(A);solve(A,dv)
    for(let i=0;i<size;i++)v[i]=b.before[i]+dv[i]
    contact(b,dt)
  }while(!settle(b,dt))
  momentum(b,dt)
  for(let i=3;i<size;i++){
    q[i]+=dt*v[i]
    b.work+=dt*torque[i]*v[i]
  }
  b.time+=dt
  freeBase(b)
  sample(b)
}
