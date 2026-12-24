// The face brush picks on a head of the MetaHuman archive, with its skin first and its teeth
// and eyes apart. Here every part of the GNM head goes in as skin.
import {HEAD,TEETH,EYE} from '../../head/archive.js'
import {createPicker} from '../../head/picking.js'

// points are the vertices of the head in the reference frame, faces its triangles, and only
// the first ones, up to skin, can be edited. ids are the vertices of the body.
export async function pickHead({points,faces,ids,skin}){
  const apart={teeth:new Float32Array(3*TEETH),eyeLeft:new Float32Array(3*EYE),eyeRight:new Float32Array(3*EYE)}
  const picker=await createPicker(points,faces,{native:points,teethFaces:[],eyeLeftFaces:[],eyeRightFaces:[]})
  let last,packed
  function pack(model){
    if(last===model)return packed
    const positions=new Float32Array(3*HEAD)
    ids.forEach((id,i)=>{for(let c=0;c<3;c++)positions[3*i+c]=model.positions[3*id+c]})
    last=model
    return packed={positions,head:{anchor:positions,...apart}}
  }
  return {query(model,...rest){
    const hit=picker.query(pack(model),...rest)
    return hit&&{...hit,face:hit.id<skin}
  }}
}
