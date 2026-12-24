// The published GNM body equations: linear shape bases, forward kinematics
// over world-aligned joint rotations, swing-twist helper joints and linear
// blend skinning. Apache 2.0 model, see services/gnm-convert.mjs.
import {Matrix3,Quaternion,Vector3} from 'three'

// Adds weighted components of a quantized basis to packed coordinates.
export function addBasis(out,steps,scales,weights){
  const size=steps.length/scales.length
  for(let c=0;c<scales.length;c++){
    const w=weights[c]*scales[c]
    if(!w)continue
    for(let i=0,k=c*size;i<size;i++,k++)out[i]+=w*steps[k]
  }
  return out
}
export function addJoints(out,basis,weights){
  const size=out.length
  for(let c=0;c<weights.length;c++){
    const w=weights[c]
    if(!w)continue
    for(let i=0,k=c*size;i<size;i++,k++)out[i]+=w*basis[k]
  }
  return out
}
export function shapeGnm(data,identity,expression){
  const positions=Float32Array.from(data.template)
  addBasis(positions,data.identity,data.identityScales,identity)
  if(expression)addBasis(positions,data.expression,data.expressionScales,expression)
  const joints=addJoints(Float32Array.from(data.templateJoints),data.identityJoints,identity)
  return {positions,joints}
}

// The rotation of q about a unit axis, on the double cover.
function twistAngle(q,axis){
  const sign=q.w<0?-1:1
  return 2*Math.atan2(sign*(q.x*axis.x+q.y*axis.y+q.z*axis.z),sign*q.w)
}

// skeleton lists {parent, follow, driver, scale, axis}, every parent before its
// children, and rest holds their places. Helper joints copy the joint they follow and add the
// scaled twist of their driver about its bone axis.
export function forwardKinematics(skeleton,rest,local,world,positions){
  const twist=new Quaternion(),origin=new Vector3()
  for(let i=0;i<skeleton.length;i++){
    const {parent,follow,driver,scale,axis}=skeleton[i]
    if(follow>=0){
      positions[i].copy(positions[follow])
      world[i].copy(world[follow])
      if(driver>=0){
        twist.setFromAxisAngle(axis,scale*twistAngle(local[driver],axis))
        world[i].multiply(twist)
      }
    }else if(parent<0){
      world[i].copy(local[i])
      positions[i].fromArray(rest,3*i)
    }else{
      world[i].multiplyQuaternions(world[parent],local[i])
      origin.fromArray(rest,3*i)
      origin.x-=rest[3*parent];origin.y-=rest[3*parent+1];origin.z-=rest[3*parent+2]
      positions[i].copy(origin.applyQuaternion(world[parent])).add(positions[parent])
    }
  }
}

// palette holds row-major 3x4 bind-to-posed matrices.
export function skinPalette(rest,world,positions,palette){
  const m=new Matrix3(),t=new Vector3()
  for(let i=0;i<world.length;i++){
    const {x,y,z,w}=world[i]
    const x2=x+x,y2=y+y,z2=z+z
    m.set(1-(y*y2+z*z2),x*y2-w*z2,x*z2+w*y2,
      x*y2+w*z2,1-(x*x2+z*z2),y*z2-w*x2,
      x*z2-w*y2,y*z2+w*x2,1-(x*x2+y*y2))
    t.fromArray(rest,3*i).applyMatrix3(m)
    const e=m.elements,p=positions[i],k=12*i
    palette[k]=e[0];palette[k+1]=e[3];palette[k+2]=e[6];palette[k+3]=p.x-t.x
    palette[k+4]=e[1];palette[k+5]=e[4];palette[k+6]=e[7];palette[k+7]=p.y-t.y
    palette[k+8]=e[2];palette[k+9]=e[5];palette[k+10]=e[8];palette[k+11]=p.z-t.z
  }
  return palette
}
export function skinVertices({offsets,jointIds,weights},palette,source,out,first=0,end=source.length/3){
  for(let i=first,k=3*first;i<end;i++,k+=3){
    const x=source[k],y=source[k+1],z=source[k+2]
    let u=0,v=0,w=0
    for(let h=offsets[i];h<offsets[i+1];h++){
      const j=12*jointIds[h],s=weights[h]
      u+=s*(palette[j]*x+palette[j+1]*y+palette[j+2]*z+palette[j+3])
      v+=s*(palette[j+4]*x+palette[j+5]*y+palette[j+6]*z+palette[j+7])
      w+=s*(palette[j+8]*x+palette[j+9]*y+palette[j+10]*z+palette[j+11])
    }
    out[k]=u;out[k+1]=v;out[k+2]=w
  }
  return out
}
