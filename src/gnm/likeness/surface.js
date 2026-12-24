// The most likely person behind a scanned surface. Starts from a fit to pictures of the
// scan, whose landmarks say which part is which, and lets the skin settle on the surface.
import {Matrix4,Quaternion,Vector3} from 'three'
import {backward,cholesky,forward} from './cholesky.js'
import {personAt} from './people.js'
import {bound,eyeNames,pointCount} from './person.js'
import {defaults,expressionCost} from './solve.js'

const defaultSettings={
  // Metres: what the surface leaves unsure, how far apart skin and scan may lie at first
  // and in the end, and how firmly a point keeps to its place along the skin.
  unsure:.0006,reach:[.014,.004],slide:.004,rounds:14,own:6}

// start is what solvePerson found. points and normals of the skin come from
// surfaceOf(person, values). closest(p) gives the nearest place on the scan, in the space
// of the head, and its normal.
export async function settle({points,people,start,values,channels,surfaceOf,closest,options={},progress=()=>{}}){
  const set={...defaultSettings,...options},{count}=points,E=eyeNames.length,C=channels.length
  const W=people.count,ways=people.fields(points)
  const costs=channels.map(name=>expressionCost(name))
  let x={place:Float64Array.from(start.place),eyes:{...start.eyes},own:Float64Array.from(start.own)},face=Float64Array.from(values)
  const pose=new Matrix4(),p=new Vector3(),n=new Vector3(),centre=new Vector3()
  // Scans come with either winding. Most of the skin says which way is out.
  let gap=Infinity,out=0
  for(let it=0;it<set.rounds;it++){
    await progress((it+1)/set.rounds)
    const {positions,normals}=surfaceOf(personAt(people,x),face),stage=it>=set.rounds-set.own,P=stage?3*pointCount:0,S=W+E+P,N=S+C+7
    const reach=set.reach[0]+(set.reach[1]-set.reach[0])*Math.min(1,it/(set.rounds-set.own)),hits=[],rows=[]
    const turn=new Quaternion(),size=new Vector3(),shift=new Vector3();pose.decompose(shift,turn,size)
    centre.set(0,0,0)
    for(let k=0;k<count;k++){
      p.fromArray(positions,3*k).applyMatrix4(pose);n.fromArray(normals,3*k).applyQuaternion(turn)
      const hit=closest(p)
      if(hit&&hit.distance<=reach)hits.push({k,p:p.clone(),n:hit.normal.clone(),place:hit.point.clone(),toward:hit.normal.dot(n)})
    }
    out||=hits.reduce((s,{toward})=>s+Math.sign(toward),0)<0?-1:1
    for(const {k,p,n,place,toward} of hits)if(out*toward>=.6){
      n.multiplyScalar(out)
      const d=n.dot(p.clone().sub(place)),e=(d/(.35*reach))**2
      rows.push({k,p,n,d,w:1/(1+e)**2})
      centre.add(p)
    }
    if(rows.length<.3*count)throw Error('The scan shows too little of a face.')
    centre.multiplyScalar(1/rows.length)
    gap=rows.map(({d})=>Math.abs(d)).sort((a,b)=>a-b)[rows.length>>1]
    // Each point pulls along the normal of the scan and holds a little in every direction.
    const back=turn.clone().invert(),axes=[0,1,2].map(c=>new Vector3(+(c===0),+(c===1),+(c===2)).applyQuaternion(back).multiplyScalar(size.x))
    const M=4*rows.length,J=Array.from({length:N},()=>new Float64Array(M)),res=new Float64Array(M),local=new Vector3(),arm=new Vector3()
    const scale=rows.map(({w})=>[Math.sqrt(.12*w)/set.unsure,Math.sqrt(.12*w)/set.slide])
    const put=(col,m,v)=>{const [a,b]=scale[m];col[4*m]=a*v.dot(rows[m].n);col[4*m+1]=b*v.x;col[4*m+2]=b*v.y;col[4*m+3]=b*v.z}
    const world=(d,i)=>arm.set(axes[0].x*d[i]+axes[0].y*d[i+1]+axes[0].z*d[i+2],axes[1].x*d[i]+axes[1].y*d[i+1]+axes[1].z*d[i+2],axes[2].x*d[i]+axes[2].y*d[i+1]+axes[2].z*d[i+2])
    const fill=(col,d)=>rows.forEach(({k},m)=>put(col,m,world(d,3*k)))
    ways.forEach((d,k)=>fill(J[k],d));points.eyes(x.eyes).forEach((d,k)=>fill(J[W+k],d))
    if(stage){
      const row=new Map(rows.map(({k},m)=>[k,m]))
      points.reach.forEach((list,i)=>list.forEach(([k,weight])=>{
        if(row.has(k))for(let c=0;c<3;c++){const d=[0,0,0];d[c]=weight;put(J[W+E+3*i+c],row.get(k),world(d,0))}
      }))
    }
    points.fields.forEach((d,k)=>fill(J[S+k],d))
    rows.forEach(({p,d},m)=>{
      local.copy(p).sub(centre)
      for(let c=0;c<3;c++)put(J[S+C+c],m,arm.set(+(c===0),+(c===1),+(c===2)))
      for(let c=0;c<3;c++)put(J[S+C+3+c],m,arm.set(+(c===0),+(c===1),+(c===2)).cross(local))
      put(J[S+C+6],m,arm.copy(local))
      res[4*m]=-scale[m][0]*d
    })
    const {middle}=people.strangeness(x.place),now=[...x.place.map((v,k)=>v-middle[k]),...eyeNames.map(e=>x.eyes[e]),...stage?x.own:[],...face]
    const spread=i=>i<W?1:i<W+E?defaults.eyes[eyeNames[i-W]]:i<S?defaults.point:costs[i-S].spread
    const g=J.map((col,i)=>{let v=0;for(let m=0;m<M;m++)v+=col[m]*res[m];return i<S+C?v-now[i]/spread(i)**2-(i<S?0:costs[i-S].ease):v})
    const free=J.map((_,i)=>i).filter(i=>i<S||i>=S+C||now[i]>0||g[i]>0),F=free.length,H=new Float64Array(F*F)
    for(let i=0;i<F;i++){
      const a=J[free[i]]
      for(let j=0;j<=i;j++){const b=J[free[j]];let v=0;for(let m=0;m<M;m++)v+=a[m]*b[m];H[i*F+j]=v}
      if(free[i]<S+C)H[i*F+i]+=1/spread(free[i])**2
      H[i*F+i]*=1.001
    }
    if(!cholesky(H,F))throw Error('The scan does not describe one face.')
    const step=Float64Array.from(free,i=>g[i]),move=new Float64Array(N)
    forward(H,F,step);backward(H,F,step);free.forEach((i,k)=>{move[i]=step[k]})
    x={place:x.place.map((v,k)=>v+move[k]),eyes:Object.fromEntries(eyeNames.map((e,k)=>[e,bound(e,x.eyes[e]+move[W+k])])),
      own:stage?x.own.map((v,k)=>v+move[W+E+k]):x.own}
    face=face.map((v,k)=>Math.max(0,Math.min(1,v+move[S+k])))
    const [tx,ty,tz,rx,ry,rz,grow]=move.slice(S+C),spin=new Quaternion(rx/2,ry/2,rz/2,1).normalize(),by=Math.exp(grow)
    pose.premultiply(new Matrix4().makeTranslation(-centre.x,-centre.y,-centre.z)).premultiply(new Matrix4().compose(new Vector3(centre.x+tx,centre.y+ty,centre.z+tz),spin,new Vector3(by,by,by)))
  }
  return {...personAt(people,x),values:face,gap}
}
