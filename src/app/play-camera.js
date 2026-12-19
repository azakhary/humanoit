import {Quaternion,Vector3} from 'three'

// Temporary test cameras. Never change the authored camera settings.
export function playCamera(ctx){
  let mode='orbit',saved=null
  const eye=new Vector3(),forward=new Vector3(),position=new Vector3(),target=new Vector3(),q=new Quaternion(),restQ=new Quaternion()
  function restore(){
    if(!saved)return
    const {stage,view,projection,enabled,fov}=saved
    saved=null
    if(ctx.stage!==stage)return
    stage.setProjection(projection)
    stage.camera.fov=fov;stage.camera.updateProjectionMatrix()
    stage.orbit.enabled=enabled
    ctx.view.restore(view)
  }
  function set(next){
    if(!['orbit','pov','third','turntable'].includes(next))return
    restore();mode=next
  }
  function apply(frame,time,length,control=null){
    if(!frame?.joints||!ctx.stage)return
    if(mode==='orbit')return
    const stage=ctx.stage,body=ctx.runtime.root
    const head=body.jointNames.indexOf('head')
    if(head<0||frame.joints.length<3*head+3)return
    if(!saved){
      ctx.view.stop()
      saved={stage,view:ctx.view.save(ctx.crop,ctx.side),projection:stage.camera.isOrthographicCamera,enabled:stage.orbit.enabled,fov:stage.camera.fov}
      stage.setProjection(false);stage.setCropDepth(0);stage.orbit.enabled=false
    }
    eye.fromArray(frame.joints,head*3)
    // Relative skull orientation, in the fitted body's world space.
    forward.set(0,0,1)
    if(frame.rotations?.length>=4*head+4&&frame.rest?.rotations?.length>=4*head+4){
      q.fromArray(frame.rotations,head*4).normalize()
      restQ.fromArray(frame.rest.rotations,head*4).normalize().invert()
      forward.applyQuaternion(q.multiply(restQ)).normalize()
    }
    // Use the same eye landmarks as the existing editor's eye crop.
    const ids=[4009,3896,938,825]
    if(frame.positions?.length>3*4009+2){
      eye.setScalar(0)
      for(const id of ids)eye.add(position.fromArray(frame.positions,id*3))
      eye.multiplyScalar(.25)
    }else eye.y+=.055
    if(![eye.x,eye.y,eye.z,forward.x,forward.y,forward.z].every(Number.isFinite))return
    const skullForward=control&&mode==='pov'?forward.clone():null
    if(control&&(mode==='pov'||mode==='third')){
      forward.set(Math.sin(control.yaw),0,Math.cos(control.yaw))
      stage.camera.fov=mode==='pov'?65:52;stage.camera.updateProjectionMatrix()
    }
    if(mode==='pov'){
      // Slightly ahead of the eyes to avoid clipping the face surface.
      position.copy(eye).addScaledVector(skullForward??forward,.10)
      if(control){const c=Math.cos(control.pitch);forward.set(Math.sin(control.yaw)*c,Math.sin(control.pitch),Math.cos(control.yaw)*c)}
      target.copy(position).addScaledVector(forward,2)
    }else if(mode==='third'){
      forward.y=0
      if(forward.lengthSq()<.01)forward.set(0,0,1)
      forward.normalize()
      target.copy(eye);target.y-=.52
      position.copy(target).addScaledVector(forward,-2.8);position.y+=.65
      if(control)position.y-=Math.sin(control.pitch)*1.5
    }else{
      target.copy(eye);target.y-=.66
      const angle=time/Math.max(length,1)*Math.PI*8
      position.copy(target).add(new Vector3(2.8*Math.sin(angle),.25,2.8*Math.cos(angle)))
    }
    stage.camera.up.set(0,1,0)
    stage.camera.position.copy(position)
    stage.orbit.target.copy(target)
    stage.orbit.update()
  }
  return {apply,set,restore,get mode(){return mode}}
}
