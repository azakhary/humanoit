// Garments are cut from the joints of the body that wears them, and drawn for the MetaHuman
// skeleton. This gives them the frames of this body with its joints where they expect them.
import {Euler} from 'three'
import {createPoser} from '../posing/index.js'

// The joints of this body lie at other places of the spine and the foot. Each row says where
// along it the same point is: the name a garment asks for, two joints and the share of the way
// between them. The neck starts higher above its lower joint, where it leaves the shoulders, and
// the middle of the toes lies closer to the big toe than the joint at the ball of the foot.
const cutJoints=[['neck_01','neck_01','neck_02',.69],['neck_02','neck_02','head',.44],
  ...['_l','_r'].map(side=>['ball'+side,'ball'+side,'bigtoe_01'+side,.33])]
// Arms held level without the collar bones leave a notch in the skin of this shoulder, which
// every sleeve would keep.
const cutPose='t'
// Trousers and boots are drawn for legs that stand under the hips on level feet. These stand
// wider and lean back.
const angles=Object.fromEntries(['_l','_r'].flatMap(side=>[['thigh'+side,[0,6,3]],['foot'+side,[0,-6,-3]]]))

// The angles of a pose turn this skeleton without corrective joints.
const euler=new Euler(0,0,0,'ZYX')
export const correctives={evaluate(d,q){q.forEach((turn,i)=>turn.setFromEuler(euler.set(d[9*i+3],d[9*i+4],d[9*i+5])))}}

export function createWearer(body){
  const frames=new WeakMap(),at=name=>3*body.jointNames.indexOf(name)
  function place(joints,out=new Float32Array(joints.length)){
    out.set(joints)
    for(const [name,a,b,t] of cutJoints)
      for(let c=0;c<3;c++)out[at(name)+c]=joints[at(a)+c]+(joints[at(b)+c]-joints[at(a)+c])*t
    return out
  }
  // The same frame for the same frame of the body, which a playback moves in place. A frame
  // that is already dressed stays as it is.
  function dressed(frame){
    if(!frame||frame.dressed)return frame
    const worn=frames.get(frame)??{},{joints,restJoints}=worn
    frames.set(frame,worn)
    for(const key of Object.keys(worn))if(!(key in frame))delete worn[key]
    return Object.assign(worn,frame,{dressed:true,joints:place(frame.joints,joints)},
      frame.restJoints&&{restJoints:place(frame.restJoints,restJoints)})
  }
  function dress(make,item,frame,layer,identity,refresh,prepared){
    const garment=make(this,item,dressed(frame),layer,identity&&(()=>dressed(identity())),refresh,prepared),{update}=garment
    garment.update=(frame,...rest)=>update(dressed(frame),...rest)
    return garment
  }
  function cutFrame(model,canonical){
    const pose=createPoser({...this,...model.skin,correctives,poseSkin:null})
    return dressed({...pose(model.rest,canonical?'asianFitted':cutPose,{angles:canonical?undefined:angles})})
  }
  return {dressed,dress,cutFrame}
}
