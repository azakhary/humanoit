import {Quaternion,Vector3} from 'three'
import {boardPivot} from './photo-placement.js'

const pivot=new Vector3(...boardPivot)
// The head of the body in this state, at rest and as it is held.
export function readHead(ctx,state){
  const {body}=ctx,{head}=body,m=ctx.fitIdentity(false,state),joint=name=>body.jointNames.indexOf(name)
  const at=(array,name)=>new Vector3().fromArray(array,3*joint(name))
  const turn=new Quaternion().fromArray(m.rotations,4*joint('head')).multiply(new Quaternion().fromArray(m.restRotations,4*joint('head')).invert())
  const base=new Float64Array(3*head.ids.length),origin=at(m.restJoints,'head'),v=new Vector3()
  head.ids.forEach((id,i)=>{for(let c=0;c<3;c++)base[3*i+c]=m.restPositions[3*id+c]})
  return {base,eyeAt:['eye_l','eye_r'].map(name=>at(m.restJoints,name).toArray()),
    turn:axis=>v.set(+(axis===0),+(axis===1),+(axis===2)).applyQuaternion(turn).toArray(),
    frame(points){
      const out=new Float64Array(points.length)
      for(let i=0;i<points.length;i+=3)v.fromArray(points,i).sub(origin).applyQuaternion(turn).sub(pivot).toArray(out,i)
      return out
    }}
}
