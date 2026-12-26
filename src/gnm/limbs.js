import {smooth} from '../math/mesh.js'

// Limb skin weights in the shape the garment, material and dynamics code reads.
export function limbWeights({skeleton,offsets,jointIds,weights},{positions,joints:at}){
  const count=offsets.length-1
  const sets={bicep:/^(upperarm|clavicle)_/,forearm:/^lowerarm_/,hand:/^(hand|thumb|index|middle|ring|pinky)_/,
    thigh:/^thigh_/,calf:/^calf_/,gluteus:/^(pelvis$|thigh_)/,head:/^(head$|eye_)/}
  const out=Object.fromEntries(['bicep','elbow','forearm','wrist','hand','thigh','calf','gluteus','head'].map(name=>[name,new Float32Array(count)]))
  for(const [name,pattern] of Object.entries(sets)){
    const hit=skeleton.limbs.map(name=>pattern.test(name))
    for(let v=0;v<count;v++)for(let k=offsets[v];k<offsets[v+1];k++)if(hit[jointIds[k]])out[name][v]+=weights[k]
  }
  // The seat is the back of the hip, from the crest down to the fold.
  const [,hipY,hipZ]=at.subarray(3*skeleton.index.get('thigh_l'))
  for(let v=0;v<count;v++){
    const rise=positions[3*v+1]-hipY,back=hipZ-positions[3*v+2]
    out.gluteus[v]*=smooth(0,.06,back)*smooth(-.13,-.06,rise)*smooth(.12,.04,rise)
  }
  return out
}
