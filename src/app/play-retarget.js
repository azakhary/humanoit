import {Euler,Quaternion,Vector3} from 'three'
import {createRetargeter} from '../motion/retarget.js'
// Add an approximate FK gait and world root transform after the original
// retargeter. Its normal planted stance is not designed for locomotion.
export function sandboxRetarget(state){
  return (body,rest)=>{
    const original=createRetargeter(body,rest),names=body.jointNames
    const root=body.parents.findIndex(p=>p<0)
    const bind=new Quaternion(),inv=new Quaternion(),q=new Quaternion(),yaw=new Quaternion(),e=new Euler(0,0,0,'ZYX'),axis=new Vector3()
    const up=new Vector3(0,1,0),worldX=new Vector3(1,0,0)
    function apply(name,angle,d){
      const i=names.indexOf(name);if(i<0)return
      const k=i*9
      bind.fromArray(rest.rotations,4*i).normalize()
      axis.copy(worldX).applyQuaternion(inv.copy(bind).invert())
      q.setFromEuler(e.set(d[k+3],d[k+4],d[k+5],'ZYX'))
      q.multiply(yaw.setFromAxisAngle(axis,angle));e.setFromQuaternion(q,'ZYX')
      d[k+3]=e.x;d[k+4]=e.y;d[k+5]=e.z
    }
    return (rotations,translations,d)=>{
      original(rotations,translations,d)
      const {x,z,heading,phase,weight,running,y}=state
      const gain=weight*(running?1.15:.72)*(y>0?.25:1)
      const airborne=y>0?Math.min(1,y/.15):0
      for(const [side,sign] of [['l',1],['r',-1]]){
        const wave=Math.sin(phase)*sign
        apply('thigh_'+side,-.46*wave*gain-.35*airborne,d)
        apply('calf_'+side,.62*Math.max(0,-wave)*gain+.65*airborne,d)
        apply('upperarm_'+side,.34*wave*gain-.23*airborne,d)
      }
      if(root>=0){
        const k=root*9
        d[k]+=x;d[k+2]+=z
        bind.fromArray(rest.rotations,4*root).normalize()
        q.setFromEuler(e.set(d[k+3],d[k+4],d[k+5],'ZYX'))
        q.premultiply(inv.copy(bind).invert().multiply(yaw.setFromAxisAngle(up,heading)).multiply(bind))
        e.setFromQuaternion(q,'ZYX');d[k+3]=e.x;d[k+4]=e.y;d[k+5]=e.z
      }
      return d
    }
  }
}
