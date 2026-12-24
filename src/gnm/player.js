// Plays other expressions on a finished GNM model, in the form of src/motion/face-player.js.
import {Quaternion,Vector3} from 'three'
import {faceSample} from '../head/performance.js'

export function createPlayer({head,jointNames,mesh,portrait}){
  const joint=jointNames.indexOf('head'),step=new Vector3()
  const start=3*head.offset,end=start+3*head.vertexCount
  // With resting set the result is the resting body for the pose solver. Otherwise the
  // rest of the posed skin stands still and only the change of the face is added to it.
  const play=(model,resting=false)=>{
    const pose=head.livePose(model),out=(resting?model.restPositions:model.positions).slice()
    const turn=new Quaternion().fromArray(model.rotations,4*joint)
      .multiply(new Quaternion().fromArray(model.restRotations,4*joint).normalize().invert())
    return (raw,seal)=>{
      const live=pose(raw,seal)
      if(resting){
        for(const id of head.ids)out.set(live.positions.subarray(3*id,3*id+3),3*id)
        mesh.settleLids(out)
        return {positions:out,joints:live.joints,head:live.head}
      }
      for(let i=start;i<end;i+=3){
        step.set(live.positions[i]-model.restPositions[i],live.positions[i+1]-model.restPositions[i+1],live.positions[i+2]-model.restPositions[i+2])
          .applyQuaternion(turn)
        out[i]=model.positions[i]+step.x;out[i+1]=model.positions[i+1]+step.y;out[i+2]=model.positions[i+2]+step.z
      }
      mesh.settleLids(out)
      return {positions:out,head:live.head}
    }
  }
  // Puts the expressions between two recorded keys back on a take. The resting face of the frame
  // and of both keys around it are asked for, and the difference turns with the head.
  function refit(body,model){
    const live=play(model,true),bound=new Quaternion().fromArray(model.restRotations,4*joint).normalize().invert()
    const keys=new WeakMap(),turn=new Quaternion()
    const resting=key=>{
      if(!keys.has(key))keys.set(key,live(key.raw).positions.slice())
      return keys.get(key)
    }
    return ({positions:parts,rotations,raw},a,b,t)=>{
      const from=resting(a),to=resting(b),next=live(faceSample(raw,model.head.raw))
      turn.fromArray(rotations,4*joint).normalize().multiply(bound)
      head.skinRanges.forEach(([start,end],r)=>{
        // The skin of the face comes first, and that of the lids after teeth, eyes and lashes.
        const skin=parts[r&&5+r]
        for(let i=start;i<end;i++){
          step.set(...[0,1,2].map(c=>{const k=3*i+c;return next.positions[k]-from[k]-t*(to[k]-from[k])})).applyQuaternion(turn)
          const k=3*(i-start)
          skin[k]+=step.x;skin[k+1]+=step.y;skin[k+2]+=step.z
        }
      })
      const shown=portrait.wear(next).head
      for(const [i,name] of ['anchor','teeth','eyeLeft','eyeRight','lashes'].entries())parts[i+1].set(shown[name])
    }
  }
  return {play,refit}
}
