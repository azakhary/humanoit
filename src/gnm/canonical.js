// Humanoit's hand and foot code selects surface areas with limits in metres
// that were tuned where a hand or foot stands in its reference A-pose. It
// receives a copy of the neutral GNM mesh with each limb moved and scaled to
// those landmarks; deformations still act on the real positions.
const frames={
  foot:{from:['foot','ball'],at:[.13,.08,0],length:.157},
  hand:{from:['hand','middle_01'],at:[.47,.99,.15],length:.087}
}
const members={
  foot:/^(calf|foot|ball|bigtoe|indextoe|middletoe|ringtoe|littletoe)(_|$)/,
  hand:/^(lowerarm|hand|thumb|index|middle|ring|pinky)(_(metacarpal|0\d))?_[lr]$/
}

export function canonicalGeometry(rig,positions,joints){
  const {skeleton,offsets,jointIds,weights}=rig
  const {index}=skeleton
  const maps=[]
  for(const [kind,{from,at,length}] of Object.entries(frames))for(const [tag,sign] of [['_l',1],['_r',-1]]){
    const [a,b]=from.map(name=>Array.from(joints.subarray(3*index.get(name+tag),3*index.get(name+tag)+3)))
    const scale=length/Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    const target=[sign*at[0],at[1],at[2]]
    // The floor stays the floor under a foot.
    if(kind==='foot')target[1]=a[1]*scale
    const names=skeleton.joints.map(j=>j.name.endsWith(tag)&&members[kind].test(j.name.replace(/_[lr]$/,m=>kind==='foot'?'':m)))
    maps.push({names,apply:p=>[0,1,2].map(c=>target[c]+(p[c]-a[c])*scale)})
  }
  const anchor=Float32Array.from(positions)
  for(let v=0;v<anchor.length/3;v++){
    const p=positions.subarray(3*v,3*v+3)
    for(const {names,apply} of maps){
      let w=0
      for(let k=offsets[v];k<offsets[v+1];k++)if(names[jointIds[k]])w+=weights[k]
      if(!w)continue
      const q=apply(p)
      for(let c=0;c<3;c++)anchor[3*v+c]+=w*(q[c]-p[c])
    }
  }
  const base=Float32Array.from(joints,v=>v*100)
  for(let i=0;i<skeleton.joints.length;i++){
    const map=maps.find(m=>m.names[i])
    if(!map)continue
    const q=map.apply(joints.subarray(3*i,3*i+3))
    for(let c=0;c<3;c++)base[3*i+c]=q[c]*100
  }
  return {anchor,jointBase:base}
}
