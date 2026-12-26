// places.js lists which published vertex of the GNM head lies at each place of
// src/head/places.js. This answers a tool that asks by the number of the MetaHuman vertex.
import {headPlaces,rightPlaces} from '../../head/places.js'

// The gauges of src/head/landmarks.js measure between these points and markers.
const points={pt_eye_corner_inner_l:headPlaces.innerCanthus,pt_eye_corner_inner_r:rightPlaces.innerCanthus,
  pt_eye_corner_outer_l:headPlaces.outerCanthus,pt_eye_corner_outer_r:rightPlaces.outerCanthus,
  pt_mouth_corner_l:headPlaces.mouthCorner,pt_mouth_corner_r:rightPlaces.mouthCorner,
  pt_lip_upper_outer_m:headPlaces.cupidsBow,pt_lip_lower_outer_m:headPlaces.lowerLipEdge}
const gauged={landmark_48:headPlaces.cranialSide,landmark_65:rightPlaces.cranialSide,landmark_08:headPlaces.forehead,landmark_66:headPlaces.chinPoint,
  landmark_47:headPlaces.zygomaticArch,landmark_62:rightPlaces.zygomaticArch,landmark_35:headPlaces.jawAngle,landmark_02:rightPlaces.jawAngle,
  landmark_07:headPlaces.bridge,landmark_68:headPlaces.noseTip,landmark_50:headPlaces.nostrilWing,landmark_70:rightPlaces.nostrilWing,
  landmark_69:headPlaces.noseBase,landmark_05:headPlaces.lowerLip}

// A tool that asks for a place nobody measured would move some other part of the face.
export function lookup(places,what){
  return id=>{
    const own=places.get(id)
    if(own===undefined)throw Error('No '+what+' vertex lies at the MetaHuman vertex '+id+'.')
    return own
  }
}
export function faceLookup(sites,mirror){
  const own=new Map(Object.entries(headPlaces).map(([name,id])=>[id,sites[name]]))
  for(const [name,id] of Object.entries(rightPlaces))own.set(id,mirror[sites[name]])
  return {points,gauged,place:lookup(own,'GNM face')}
}
