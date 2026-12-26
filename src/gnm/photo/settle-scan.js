import {Matrix3,Matrix4,Triangle,Vector3} from 'three'
import {normals} from '../../math/mesh.js'
import {encodePerson} from '../likeness/person.js'
import {settle} from '../likeness/surface.js'
import {solveAlignment} from '../../conform/alignment.js'
import {faceSettings} from '../../head/catalog.js'
import {setFaceIdentity} from '../../app/face-recipe.js'
import {readHead} from './read-head.js'

// The turn, size and shift that carry some points onto others.
function carry(from,to,mask){
  const {matrix,scale}=solveAlignment(from,to,{mask})
  return new Matrix4().fromArray(matrix).scale(new Vector3(scale,scale,scale))
}

// Lets a face fitted to pictures of a scan settle on the scan itself.
export async function settleOn(ctx,{trees,trace},{fit,points,people,seen,state,...rest},progress,options){
  const {head}=ctx.body,{likeness}=head,{skin,points:near}=likeness.surface(),{base,eyeAt}=readHead(ctx,{...state,head:faceSettings('neutral')})
  const {values}=fit.photos[0],model=points.place(base,eyeAt,fit,values),from=[],to=[],weight=[]
  // A landmark lies where the pictures that show it best agree.
  for(let k=0;k<points.count;k++){
    const sum=new Vector3();let total=0
    seen.forEach(({photo,uv,sigma,weight})=>{
      const hit=weight[k]===1&&trace(photo.image,uv[2*k],uv[2*k+1])
      if(hit){const w=sigma[k]**-4;sum.addScaledVector(hit,w);total+=w}
    })
    if(!total)continue
    from.push(...sum.divideScalar(total).toArray());to.push(model[3*k],model[3*k+1],model[3*k+2]);weight.push(1)
  }
  if(weight.length<100)throw Error('The scan shows too little of a face.')
  // Twice, the second time without the places that are far off.
  let place=carry(from,to,weight);const v=new Vector3()
  const gaps=weight.map((_,i)=>v.fromArray(from,3*i).applyMatrix4(place).distanceTo(new Vector3().fromArray(to,3*i))),usual=gaps.slice().sort((a,b)=>a-b)[gaps.length>>1]
  place=carry(from,to,gaps.map(d=>1/(1+(d/(2*usual))**2)))
  const back=place.clone().invert(),turn=new Matrix3().getNormalMatrix(place),size=Math.cbrt(place.determinant()),q=new Vector3()
  const corner=(tree,face,c,out)=>{const {index,attributes}=tree.geometry,i=3*face+c;return out.fromBufferAttribute(attributes.position,index?index.getX(i):i)}
  const tri=new Triangle()
  function closest(p){
    q.copy(p).applyMatrix4(back)
    let found
    for(const tree of trees){
      const hit=tree.closestPointToPoint(q,{},0,.02/size)
      if(hit&&!(hit.distance>=found?.distance)){found={...hit,tree}}
    }
    if(!found)return
    corner(found.tree,found.faceIndex,0,tri.a);corner(found.tree,found.faceIndex,1,tri.b);corner(found.tree,found.faceIndex,2,tri.c)
    return {point:found.point.clone().applyMatrix4(place),normal:tri.getNormal(new Vector3()).applyMatrix3(turn).normalize(),distance:found.distance*size}
  }
  const surfaceOf=(person,values)=>{
    const all=normals(likeness.neutral(base,person).positions,head.mesh.triangles)
    return {positions:near.place(base,eyeAt,person,values),normals:Float64Array.from({length:3*skin.length},(_,k)=>all[3*skin[Math.floor(k/3)]+k%3])}
  }
  const settled=await settle({points:near,people,start:fit,values,channels:likeness.channels,surfaceOf,closest,options,progress:part=>progress('Settling on the scan · '+Math.round(100*part)+'%')})
  setFaceIdentity(state,encodePerson(settled))
  return {...rest,state,gap:settled.gap}
}
