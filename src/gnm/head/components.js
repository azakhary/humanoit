// The published face components as the shape tools use them: split into what each region does
// as a rigid body and the ways its surface varies.
import {Euler,Quaternion,Vector3} from 'three'
import {eigen} from './eigen.js'
import {joints,layout,published} from './layout.js'
import {block} from './places.js'

const jointCount=layout.joints
// The smallest range a region can be moved, turned and scaled over by hand.
const reach={move:9,turn:12,scale:.16}
// A region's shape basis holds the principal ways its surface varies between
// people, then a soft push at each of its handles for edits those do not reach.
// response is how readily each kind answers a handle.
const sideModes=30,centreModes=[28,10],response={people:.4,push:.3}
const pushReach={eye:1.6,mouth:1.5,nose:1.5,ear:1.9,chin:1.9},widePush=3

// How many ways a region varies in, on the midline and to the side of it.
export const modeCount=midline=>midline?centreModes[0]+centreModes[1]:sideModes

// The basis of a region from the one across.
export function reflected(source,target,mirror){
  const from=new Map(Array.from(source.ids,(v,k)=>[v,k])),n=3*target.ids.length,m=3*source.ids.length
  const {pca}=source,out=new Float32Array(n*target.modes)
  target.ids.forEach((v,k)=>{
    const row=from.get(opposite(v,mirror))
    if(row===undefined)return
    for(let j=0;j<target.modes;j++)for(let c=0;c<3;c++)out[j*n+3*k+c]=(c?1:-1)*pca[j*m+3*row+c]
  })
  return out
}
// The same place on the other half. Each eyeball moves as one, so any of its
// points will do; the two arches are their own reflection.
function opposite(v,mirror){
  if(v===joints.eyeLeft)return joints.eyeRight
  if(v===joints.eyeRight)return joints.eyeLeft
  const i=v-jointCount
  if(i<0)return v
  if(i<layout.head)return jointCount+mirror[i]
  if(i<layout.left)return v
  return i<layout.right?v+layout.eye:v-layout.eye
}

export function createComponents(data){
  const named=prefix=>data.identityNames.flatMap((name,i)=>name.startsWith(prefix)?[i]:[]),V=data.template.length/3
  // Faces vary with the build of the body more than with the components of the face.
  const list=named('face_'),varied=[...list,...named('body_')]
  const eye=['left_eye','right_eye'].map(name=>data.jointNames.indexOf(name)),J=data.jointNames.length
  // Centimetres one unit of a component moves a vertex of the head tables. An
  // eyeball follows its own joint, so that it stays round.
  function field(component,v,out,at){
    const i=v-jointCount
    const side=v===joints.eyeLeft||i>=layout.left&&i<layout.right?0:v===joints.eyeRight||i>=layout.right?1:-1
    if(side>=0)for(let c=0;c<3;c++)out[at+c]=100*data.identityJoints[(component*J+eye[side])*3+c]
    else if(i>=0){
      const k=(component*V+published[i])*3,scale=100*data.identityScales[component]
      for(let c=0;c<3;c++)out[at+c]=scale*data.identity[k+c]
    }else out.fill(0,at,at+3)
  }
  // Teeth and tongue have components of their own and only move with the mouth.
  const inMouth=v=>v>=jointCount+layout.head&&v<jointCount+layout.left||v===joints.upper||v===joints.lower
  function rows(p,still=()=>false){
    const n=3*p.ids.length
    return list.map(component=>{
      const out=new Float32Array(n)
      p.ids.forEach((v,k)=>{if(!still(v))field(component,v,out,3*k)})
      return out
    })
  }
  // How far lids open is an expression in the published model, not a component of
  // the face. A resting eye varies in it too.
  function lidRows(p){
    const prefix=p.id==='eye_L'?'left_eye_region_':p.id==='eye_R'?'right_eye_region_':null
    return !prefix?[]:data.expressionNames.flatMap((name,e)=>{
      if(!name.startsWith(prefix))return []
      const out=new Float32Array(3*p.ids.length),scale=50*data.expressionScales[e]
      p.ids.forEach((v,k)=>{
        const i=v-jointCount
        if(i>=0&&i<layout.head)for(let c=0;c<3;c++)out[3*k+c]=scale*data.expression[(e*V+published[i])*3+c]
      })
      return [out]
    })
  }
  function pushes(p,mean){
    const reach=pushReach[p.id.replace(/_[LR]$/,'')]??widePush,height=Math.sqrt(response.push)
    return p.handles.flatMap(handle=>{
      // The middle of a lip has no partner on the other half to share its pull with.
      const wide=p.id==='mouth'&&Math.abs(mean[3*(jointCount+handle)])<.1?1.6:1
      const at=mean.subarray(3*(jointCount+handle),3*(jointCount+handle)+3)
      const field=Float32Array.from(p.ids,v=>{
        if(v<jointCount||v>=jointCount+layout.head)return 0
        const d=Math.hypot(mean[3*v]-at[0],mean[3*v+1]-at[1],mean[3*v+2]-at[2])/(wide*reach)
        return d<1?height*(1-d)**4*(4*d+1):0
      })
      return [0,1,2].map(c=>{
        const out=new Float32Array(3*field.length)
        field.forEach((w,k)=>{out[3*k+c]=w})
        return out
      })
    })
  }
  // Least-squares translation, small rotation and scale of a field on a region.
  // Removing it leaves the change of the region's own shape.
  function similarity(p,mean){
    const n=p.ids.length,arms=new Float32Array(3*n)
    let sum=0,spread=0
    const centre=[0,0,0],tensor=new Float64Array(6)
    p.ids.forEach((v,k)=>{sum+=p.weights[k];for(let c=0;c<3;c++)centre[c]+=p.weights[k]*(mean[3*v+c]-p.origin[c])})
    for(let c=0;c<3;c++)centre[c]/=sum
    p.ids.forEach((v,k)=>{
      const w=p.weights[k],r=[0,1,2].map(c=>mean[3*v+c]-p.origin[c]-centre[c])
      arms.set(r,3*k)
      const [x,y,z]=r
      spread+=w*(x*x+y*y+z*z)
      ;[y*y+z*z,x*x+z*z,x*x+y*y,-x*y,-x*z,-y*z].forEach((v,i)=>{tensor[i]+=w*v})
    })
    const [a,b,c,d,e,f]=tensor
    const co=[b*c-f*f,e*f-d*c,d*f-e*b,a*c-e*e,d*e-a*f,a*b-d*d],det=a*co[0]+d*co[1]+e*co[2]
    const inverse=[co[0],co[1],co[2],co[1],co[3],co[4],co[2],co[4],co[5]].map(v=>v/det)
    return u=>{
      const move=[0,0,0],turn=[0,0,0]
      let grow=0
      for(let k=0;k<n;k++){
        const w=p.weights[k],i=3*k
        for(let c=0;c<3;c++)move[c]+=w*u[i+c]/sum
        const [x,y,z]=arms.subarray(i,i+3),[p1,p2,p3]=u.subarray(i,i+3)
        turn[0]+=w*(y*p3-z*p2);turn[1]+=w*(z*p1-x*p3);turn[2]+=w*(x*p2-y*p1)
        grow+=w*(x*p1+y*p2+z*p3)
      }
      const omega=[0,1,2].map(r=>inverse[3*r]*turn[0]+inverse[3*r+1]*turn[1]+inverse[3*r+2]*turn[2])
      grow/=spread
      for(let k=0;k<n;k++){
        const i=3*k,x=arms[i],y=arms[i+1],z=arms[i+2]
        u[i]-=move[0]+omega[1]*z-omega[2]*y+grow*x
        u[i+1]-=move[1]+omega[2]*x-omega[0]*z+grow*y
        u[i+2]-=move[2]+omega[0]*y-omega[1]*x+grow*z
      }
      // The same motion told about the region's own origin.
      const [cx,cy,cz]=centre,[ox,oy,oz]=omega
      return {move:[move[0]-oy*cz+oz*cy-grow*cx,move[1]-oz*cx+ox*cz-grow*cy,move[2]-ox*cy+oy*cx-grow*cz],turn:omega,grow}
    }
  }
  // Principal modes, each scaled to one standard deviation of its variation.
  function principal(fields,count){
    const n=fields.length,gram=Array.from({length:n},()=>new Float64Array(n))
    for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
      let s=0
      const a=fields[i],b=fields[j]
      for(let k=0;k<a.length;k++)s+=a[k]*b[k]
      gram[i][j]=gram[j][i]=s
    }
    return eigen(gram).slice(0,count).map(({vector})=>{
      const out=new Float32Array(fields[0].length)
      for(let i=0;i<n;i++){
        const w=vector[i],a=fields[i]
        for(let k=0;k<out.length;k++)out[k]+=w*a[k]
      }
      return out
    })
  }
  function modes(p,mean,mirror){
    const fields=[...rows(p,inMouth),...lidRows(p)],remove=similarity(p,mean)
    fields.forEach(remove)
    let result
    if(p.mirror===p.id){
      // A region on the midline keeps its symmetric and its lopsided variation
      // apart, so that a symmetric edit stays symmetric.
      const row=new Map(Array.from(p.ids,(v,k)=>[v,k]))
      const pair=Array.from(p.ids,v=>row.get(opposite(v,mirror)))
      const half=sign=>fields.map(u=>{
        const out=new Float32Array(u.length)
        pair.forEach((j,k)=>{
          if(j===undefined)return
          for(let c=0;c<3;c++)out[3*k+c]=.5*(u[3*k+c]+sign*(c?1:-1)*u[3*j+c])
        })
        return out
      })
      result=[...principal(half(1),centreModes[0]),...principal(half(-1),centreModes[1])]
    }else result=principal(fields,sideModes)
    // The sculpt solver weighs its answer against a fixed resistance. Give every
    // region the same say, so that a lid follows a handle as readily as a cheek.
    let sum=0,count=0
    p.ids.forEach((v,k)=>{
      if(p.weights[k]<.5||v<jointCount||v-jointCount>=layout.head)return
      for(const mode of result)for(let c=0;c<3;c++)sum+=mode[3*k+c]**2
      count+=3
    })
    const gain=Math.sqrt(response.people*count/sum)
    const basis=[...result.map(mode=>mode.map(v=>v*gain)),...pushes(p,mean)]
    const out=new Float32Array(basis.length*3*p.ids.length)
    basis.forEach((mode,j)=>out.set(mode,j*mode.length))
    return out
  }
  // Three standard deviations of the motion of a region as a rigid body.
  function motion(p,mean){
    const remove=similarity(p,mean),sum={move:[0,0,0],turn:[0,0,0],grow:0}
    for(const u of rows(p)){
      const m=remove(u)
      for(let c=0;c<3;c++){sum.move[c]+=m.move[c]**2;sum.turn[c]+=m.turn[c]**2}
      sum.grow+=m.grow**2
    }
    return {move:sum.move.map(v=>Math.max(reach.move,30*Math.sqrt(v))),turn:sum.turn.map(v=>Math.max(reach.turn,540/Math.PI*Math.sqrt(v))),
      scale:Math.min(.35,Math.max(reach.scale,3*Math.sqrt(sum.grow)))}
  }
  // What a mix of the components of people does to the whole head, in centimetres.
  function displacement(weights,size){
    const out=new Float32Array(3*size),d=new Float32Array(3),skin=3*(block.first-jointCount)
    const eyeballs=[joints.eyeLeft,joints.eyeRight,...Array.from({length:size-jointCount-layout.head},(_,k)=>jointCount+layout.head+k)]
    varied.forEach((component,n)=>{
      const w=weights[n]
      if(!w)return
      const scale=100*w*data.identityScales[component],row=3*component*V+skin
      for(let k=3*jointCount;k<3*(jointCount+layout.head);k++)out[k]+=scale*data.identity[row+k]
      for(const v of eyeballs){
        field(component,v,d,0)
        for(let c=0;c<3;c++)out[3*v+c]+=w*d[c]
      }
    })
    return out
  }
  // The same displacement as the state of one region: its motion as a body, its
  // modes, and offsets for what neither holds.
  function describe(p,mean,moved){
    const n=p.ids.length,u=new Float32Array(3*n)
    p.ids.forEach((v,k)=>u.set(moved.subarray(3*v,3*v+3),3*k))
    const {move,turn,grow}=similarity(p,mean)(u.slice()),scale=1+grow
    const angle=Math.hypot(...turn),axis=angle?turn.map(v=>v/angle):[0,0,1]
    const quaternion=new Quaternion().setFromAxisAngle(new Vector3(...axis),angle),back=quaternion.clone().conjugate()
    const euler=new Euler().setFromQuaternion(quaternion,'ZYX'),q=new Vector3(),offsets=new Float32Array(3*n)
    p.ids.forEach((v,k)=>{
      const arm=[0,1,2].map(c=>mean[3*v+c]-p.origin[c])
      q.set(...arm.map((a,c)=>a+u[3*k+c]-move[c])).applyQuaternion(back).divideScalar(scale)
      offsets.set([q.x-arm[0],q.y-arm[1],q.z-arm[2]],3*k)
    })
    const {pca}=p,weights=Float64Array.from({length:p.modes},(_,j)=>{
      let dot=0,length=0
      for(let k=0,i=j*3*n;k<3*n;k++,i++){dot+=offsets[k]*pca[i];length+=pca[i]**2}
      const w=length>1e-12?dot/length:0
      if(w)for(let k=0,i=j*3*n;k<3*n;k++,i++)offsets[k]-=w*pca[i]
      return w
    })
    return {translation:move.map(v=>10*v),rotation:[euler.x,euler.y,euler.z].map(v=>v*180/Math.PI),scale,weights,unit:1,offsets}
  }
  return {modes,motion,displacement,describe,count:list.length}
}
