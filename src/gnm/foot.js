// The skin weights and the pose shapes of the foot that src/gnm/mesh.js puts on.
import {smooth} from '../math/mesh.js'

// New-foot weights by bone name, blended into the GNM weights at the loop.
export function footWeights(asset,mesh,gnmWeights){
  const rows=[]
  for(let h=0;h<2;h++){
    const tag=h?'_r':'_l'
    const loop=mesh.sides[h].loop.map(i=>mesh.combined[i])
    for(let v=0;v<mesh.added;v++){
      const at=3*(mesh.newStart[h]+v),t=mesh.template
      let best=Infinity,ring=0
      for(const r of loop){
        const d=(t[at]-t[3*r])**2+(t[at+1]-t[3*r+1])**2+(t[at+2]-t[3*r+2])**2
        if(d<best){best=d;ring=r}
      }
      const own=smooth(0,.045,Math.sqrt(best)),row=new Map()
      const stored=asset.weights[v]
      for(let k=0;k<stored.length;k+=2){
        const bone=asset.weightBones[stored[k]]+tag
        row.set(bone,(row.get(bone)??0)+own*stored[k+1])
      }
      for(const [bone,w] of gnmWeights(ring))row.set(bone,(row.get(bone)??0)+(1-own)*w)
      rows.push(row)
    }
  }
  return rows
}

// Pose shapes of the new foot. Each record of the asset holds rest-space
// offsets measured at one joint angle; between the measured angles they
// blend linearly, and a change of foot size scales them.
export function footCorrectives(asset,mesh,jointNames){
  const channels=[]
  for(let h=0;h<2;h++){
    const byJoint=new Map()
    for(const {bone,axis,degrees,steps,offsets} of asset.correctives){
      const joint=jointNames.indexOf(bone+(h?'_r':'_l')),key=joint+'/'+axis
      if(!byJoint.has(key))byJoint.set(key,{side:h,angle:9*joint+3+axis,shapes:[]})
      let vertex=mesh.newStart[h]
      const at=Uint32Array.from(steps,step=>3*(vertex+=step))
      const delta=Float32Array.from(offsets,(v,i)=>v*1e-5*(h&&i%3===0?-1:1))
      byJoint.get(key).shapes.push({radians:degrees*Math.PI/180,at,delta})
    }
    channels.push(...byJoint.values())
  }
  for(const {shapes} of channels)shapes.sort((a,b)=>Math.abs(a.radians)-Math.abs(b.radians))
  // The two measured shapes around an angle, or the last one beyond them.
  function mix(shapes,angle){
    const same=shapes.filter(s=>s.radians*angle>0),size=Math.abs(angle)
    const next=same.findIndex(s=>Math.abs(s.radians)>=size)
    if(!same.length)return []
    if(next<0)return [[same.at(-1),1]]
    const high=Math.abs(same[next].radians),low=next?Math.abs(same[next-1].radians):0
    const t=(size-low)/(high-low)
    return next?[[same[next-1],1-t],[same[next],t]]:[[same[0],t]]
  }
  // Adds the shapes for the pose d to a copy of positions, or returns null.
  return function correct(d,positions,out,scales){
    let changed=false
    for(const {side,angle,shapes} of channels){
      if(Math.abs(d[angle])<1e-4)continue
      for(const [{at,delta},weight] of mix(shapes,d[angle])){
        if(!changed){out.set(positions);changed=true}
        const w=weight*scales[side]
        for(let i=0,k=0;i<at.length;i++,k+=3){
          const v=at[i]
          out[v]+=w*delta[k];out[v+1]+=w*delta[k+1];out[v+2]+=w*delta[k+2]
        }
      }
    }
    return changed?out:null
  }
}
