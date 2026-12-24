// The most likely person behind the landmarks of one or more photos: one shape for
// all of them, and an expression and a camera for each. Weighs how sure the detector is
// of every point against how much people differ, by damped Gauss-Newton steps.
import {backward,cholesky,forward} from './cholesky.js'
import {personAt} from './people.js'
import {bound,eyeNames,pointCount} from './person.js'

const rad=Math.PI/180
// The camera of a photo, as reference-camera.js draws it: yaw, pitch and roll about the
// middle of the head in degrees, distance as a logarithm of metres, the size of the
// photo as a logarithm of its height in metres, and where that middle lies on it.
const cameraSize=7
export function project([yaw,pitch,roll,logDistance,logHeight,x,y],p,out,k=0,i=0){
  const cy=Math.cos(yaw*rad),sy=Math.sin(yaw*rad),cp=Math.cos(pitch*rad),sp=Math.sin(pitch*rad),cr=Math.cos(roll*rad),sr=Math.sin(roll*rad)
  const px=p[i],py=p[i+1],pz=p[i+2]
  const u=cy*px-sy*pz,w=sy*px+cy*pz,v=cp*py-sp*w,depth=sp*py+cp*w
  const d=Math.exp(logDistance),scale=d/(d-depth)*Math.exp(-logHeight)
  out[k]=x+scale*(cr*u-sr*v);out[k+1]=y+scale*(sr*u+cr*v)
}

export const defaults={
  // Landmarks err together, so only a share of them counts as evidence. The first stage
  // finds the person, the expression and the camera together. The second follows the
  // landmarks further, into what is this person's own.
  stages:[{rounds:12,evidence:.1},{rounds:5,evidence:.25,own:true}],
  // The share of the head's size that every landmark is unsure by, whatever the detector
  // says, and the residual beyond which it is an outlier.
  floor:.0035,outlier:2.5,
  // Spread of people: eyes in the units of eye-form.js, and in millimetres how far a face
  // may leave what people are like at each point.
  eyes:{width:1.1,height:.6,lower:.4,tilt:1,show:.3,fold:.3,hood:.25,corner:.3},point:1.2,
  // An expression costs from the first moment, so a face at rest is the first guess.
  expression:{ease:.3,spread:2},gaze:{ease:.2,spread:.6},
  distance:[Math.log(.95),.45],
  // How much less likely than each other women and men are, from what else the photos show.
  unlikely:[0,0]
}
// A look costs less than any other expression.
export const expressionCost=(name,{gaze,expression}=defaults)=>name.startsWith('eyeLook')?gaze:expression

// view: {base, eyeAt, frame(points) -> points about the middle of the head in the world,
//   turn(axis) -> where an axis of the resting body points there}
// photos: [{uv (x, y per landmark, from the middle of the photo in heights, y up), sigma,
//   weight per landmark, start: camera}]
// held: what stays as the base has it, 'person' or 'expression' or both.
export async function solvePerson({points,people,photos,view,held=[],options={},progress=()=>{}}){
  const person=!held.includes('person'),expressive=!held.includes('expression')
  const set={...defaults,...options},{count}=points,F=photos.length,E=eyeNames.length,C=points.fields.length
  const costs=set.channels.map(name=>expressionCost(name,set))
  const limit=set.channels.map(name=>/^mouth(Left|Right)|^jaw(Left|Right|Fwd)|eyeWiden/.test(name)?.8:1.1)
  // place says where among people the person is, own how their face leaves it.
  const W=person?people.count:0,ways=person?people.fields(points):[]
  const told=x=>person?personAt(people,x):{shape:[],eyes:x.eyes,points:x.own}
  const average={place:new Float64Array(W),eyes:Object.fromEntries(eyeNames.map(n=>[n,0])),own:new Float64Array(3*pointCount),
    photos:photos.map(p=>({values:new Float64Array(C),camera:p.start.slice(),sealed:false}))}
  const height=photos.map(p=>{let lo=Infinity,hi=-Infinity;for(let k=0;k<count;k++)if(p.weight[k]>0){lo=Math.min(lo,p.uv[2*k+1]);hi=Math.max(hi,p.uv[2*k+1])}return hi-lo})
  const spread=photos.map((p,f)=>Float64Array.from({length:count},(_,k)=>Math.hypot(p.sigma[k],set.floor*height[f])))
  const eyeSpread=eyeNames.map(n=>set.eyes[n])

  function residual(x,f,evidence){
    const {uv,weight}=photos[f],{values,camera,sealed}=x.photos[f]
    const world=view.frame(points.place(view.base,view.eyeAt,x.told??=told(x),values,sealed)),at=new Float64Array(2),r=new Float64Array(2*count),w=new Float64Array(count)
    let cost=0
    for(let k=0;k<count;k++){
      if(!(weight[k]>0))continue
      project(camera,world,at,0,3*k)
      const s=spread[f][k],a=r[2*k]=(at[0]-uv[2*k])/s,b=r[2*k+1]=(at[1]-uv[2*k+1])/s
      // Student's t: far points lose their say.
      const e=(a*a+b*b)/(set.outlier*set.outlier)
      w[k]=evidence*weight[k]/(1+e)
      cost+=evidence*weight[k]*set.outlier*set.outlier*Math.log1p(e)
    }
    return {world,r,w,cost}
  }
  const prior=(x,kin)=>{
    let c=person?people.strangeness(x.place,kin).cost:0
    eyeNames.forEach((n,k)=>{c+=(x.eyes[n]/eyeSpread[k])**2})
    for(const v of x.own)c+=(v/set.point)**2
    for(const {values,camera} of x.photos){
      values.forEach((v,k)=>{const {ease,spread}=costs[k];c+=2*ease*v+(v/spread)**2})
      c+=((camera[3]-set.distance[0])/set.distance[1])**2
    }
    return c
  }
  const total=(x,parts,kin)=>parts.reduce((s,p)=>s+p.cost,0)+prior(x,kin)
  const [first,...later]=set.stages,kins=person?people.sexes:[undefined]
  const planned=kins.length*first.rounds+later.reduce((n,s)=>n+s.rounds,0)
  let round=0
  // Improves a guess for some rounds, among the groups of people in kin.
  async function refine(x,{rounds,evidence,own},kin){
    let parts
    const stage=own&&person,S=person?W+E+(stage?3*pointCount:0):0,P=C+cameraSize
    // Lips that look closed touch. Marks a hair apart would leave a slit between them.
    if(own&&expressive)for(const [f,photo] of x.photos.entries()){
      const [open,shut]=[x,{...x,photos:x.photos.map(p=>({...p,sealed:true}))}].map(x=>residual(x,f,evidence))
      const way=shut.world.reduce((most,v,k)=>Math.max(most,Math.abs(v-open.world[k])),0)
      photo.sealed=way<hair&&shut.cost<1.05*open.cost
    }
    let damping=1e-2,cost=total(x,parts=photos.map((_,f)=>residual(x,f,evidence)),kin)
    for(let it=0;it<rounds;it++){
      await progress(++round/planned)
      const eyes=person?points.eyes(x.eyes):[],H=new Float64Array(S*S),g=new Float64Array(S)
      const hold=(k,value,spread)=>{H[k*S+k]+=1/spread**2;g[k]-=value/spread**2}
      if(person){
        const {middle}=people.strangeness(x.place,kin)
        x.place.forEach((v,k)=>hold(k,v-middle[k],1))
        eyeNames.forEach((n,e)=>hold(W+e,x.eyes[n],eyeSpread[e]))
        if(stage)x.own.forEach((v,k)=>hold(W+E+k,v,set.point))
      }
      const blocks=photos.map((_,f)=>{
        const {world,r,w}=parts[f],{values,camera}=x.photos[f],s=spread[f]
        const N=S+P,rows=[],step=1e-5,a=new Float64Array(2),b=new Float64Array(2),q=new Float64Array(3)
        // Derivative of the picture with respect to a move of each point.
        const turned=new Float64Array(6*count)
        for(let k=0;k<count;k++){
          if(!(w[k]>0))continue
          for(let c=0;c<3;c++){
            const unit=view.turn(c)
            for(let d=0;d<3;d++)q[d]=world[3*k+d]+step*unit[d]
            project(camera,q,a)
            for(let d=0;d<3;d++)q[d]=world[3*k+d]-step*unit[d]
            project(camera,q,b)
            turned[6*k+c]=(a[0]-b[0])/(2*step*s[k]);turned[6*k+3+c]=(a[1]-b[1])/(2*step*s[k])
          }
        }
        const used=[];for(let k=0;k<count;k++)if(w[k]>0)used.push(k)
        const M=2*used.length,J=Array.from({length:N},()=>new Float64Array(M))
        const fill=(col,d)=>used.forEach((k,m)=>{
          const i=3*k,t=6*k
          col[2*m]=turned[t]*d[i]+turned[t+1]*d[i+1]+turned[t+2]*d[i+2]
          col[2*m+1]=turned[t+3]*d[i]+turned[t+4]*d[i+1]+turned[t+5]*d[i+2]
        })
        ways.forEach((d,k)=>fill(J[k],d))
        eyes.forEach((d,k)=>fill(J[W+k],d))
        if(stage){
          const row=new Map(used.map((k,m)=>[k,m]))
          points.reach.forEach((list,n)=>list.forEach(([k,weight])=>{
            const m=row.get(k)
            if(m!==undefined)for(let c=0;c<3;c++){const col=J[W+E+3*n+c];col[2*m]=weight*turned[6*k+c];col[2*m+1]=weight*turned[6*k+3+c]}
          }))
        }
        points.fields.forEach((d,k)=>fill(J[S+k],d))
        for(let c=0;c<cameraSize;c++){
          const h=c<3?1e-3:1e-5,up=camera.slice(),down=camera.slice(),col=J[S+C+c]
          up[c]+=h;down[c]-=h
          used.forEach((k,m)=>{
            project(up,world,a,0,3*k);project(down,world,b,0,3*k)
            col[2*m]=(a[0]-b[0])/(2*h*s[k]);col[2*m+1]=(a[1]-b[1])/(2*h*s[k])
          })
        }
        const root=Float64Array.from({length:M},(_,m)=>Math.sqrt(w[used[m>>1]])),res=Float64Array.from({length:M},(_,m)=>-root[m]*r[2*used[m>>1]+(m&1)])
        for(const col of J)for(let m=0;m<M;m++)col[m]*=root[m]
        const grad=new Float64Array(P)
        for(let i=0;i<P;i++){let v=0;const col=J[S+i];for(let m=0;m<M;m++)v+=col[m]*res[m];grad[i]=v}
        values.forEach((v,k)=>{const {ease,spread}=costs[k];grad[k]-=ease+v/spread**2})
        grad[C+3]-=(camera[3]-set.distance[0])/set.distance[1]**2
        // A channel that rests at the end of its range and would leave it stays there.
        const free=[]
        for(let i=0;i<P;i++)if(i>=C||expressive&&!(values[i]<=0&&grad[i]<=0||values[i]>=limit[i]&&grad[i]>=0))free.push(i)
        const n=free.length,A=new Float64Array(n*n),B=Array.from({length:n},()=>new Float64Array(S+1))
        for(let i=0;i<n;i++){
          const col=J[S+free[i]]
          for(let j=0;j<=i;j++){const other=J[S+free[j]];let v=0;for(let m=0;m<M;m++)v+=col[m]*other[m];A[i*n+j]=v}
          if(free[i]<C)A[i*n+i]+=1/costs[free[i]].spread**2
          else if(free[i]===C+3)A[i*n+i]+=1/set.distance[1]**2
          A[i*n+i]+=damping*(A[i*n+i]+1e-9)
          for(let k=0;k<S;k++){const other=J[k];let v=0;for(let m=0;m<M;m++)v+=col[m]*other[m];B[i][k]=v}
          B[i][S]=grad[free[i]]
        }
        if(!cholesky(A,n))throw Error('The photo leaves the camera open.')
        // Eliminate what belongs to this photo alone.
        for(let i=0;i<n;i++){
          const row=B[i]
          for(let k=0;k<i;k++){const l=A[i*n+k],other=B[k];if(l)for(let c=0;c<=S;c++)row[c]-=l*other[c]}
          const d=A[i*n+i];for(let c=0;c<=S;c++)row[c]/=d
        }
        for(let i=0;i<S;i++){
          const col=J[i]
          for(let j=0;j<=i;j++){
            const other=J[j];let v=0
            for(let m=0;m<M;m++)v+=col[m]*other[m]
            for(let k=0;k<n;k++)v-=B[k][i]*B[k][j]
            H[i*S+j]+=v
          }
          let v=0
          for(let m=0;m<M;m++)v+=col[m]*res[m]
          for(let k=0;k<n;k++)v-=B[k][i]*B[k][S]
          g[i]+=v
        }
        return {free,A,B,n}
      })
      for(let i=0;i<S;i++)H[i*S+i]*=1+damping
      if(!cholesky(H,S))throw Error('The landmarks do not describe one face.')
      forward(H,S,g);backward(H,S,g)
      const moves=blocks.map(({free,A,B,n})=>{
        const b=Float64Array.from({length:n},(_,i)=>{let v=B[i][S];for(let k=0;k<S;k++)v-=B[i][k]*g[k];return v}),out=new Float64Array(P)
        backward(A,n,b);free.forEach((k,i)=>{out[k]=b[i]})
        return out
      })
      let better=false
      for(const t of [1,.5,.2]){
        const next={place:x.place.map((v,k)=>v+t*g[k]),
          eyes:person?Object.fromEntries(eyeNames.map((n,k)=>[n,bound(n,x.eyes[n]+t*g[W+k])])):x.eyes,
          own:stage?x.own.map((v,k)=>v+t*g[W+E+k]):x.own,
          photos:x.photos.map(({values,camera,sealed},f)=>({sealed,values:values.map((v,k)=>Math.max(0,Math.min(limit[k],v+t*moves[f][k]))),camera:camera.map((v,k)=>v+t*moves[f][C+k])}))}
        const now=photos.map((_,f)=>residual(next,f,evidence)),value=total(next,now,kin)
        if(!(value<cost))continue
        better=cost-value>1e-3*cost;x=next;parts=now;cost=value;damping=Math.max(1e-5,damping*.3)
        break
      }
      if(!better&&(damping*=8)>1)break
    }
    return {x,parts,cost,kin}
  }
  // A search among everybody can stop at the wrong sex, whose heads differ where no
  // photo looks.
  let best
  for(const kin of kins){
    const found=await refine(average,first,kin),cost=found.cost+set.unlikely[kins.indexOf(kin)]
    if(!best||cost<best.odds)best={...found,odds:cost}
  }
  for(const stage of later)best=await refine(best.x,stage,best.kin)
  const {x,parts}=best
  return {...told(x),place:x.place,own:x.own,photos:x.photos,parts}
}
// Metres that closing lips may have to travel.
const hair=.003
