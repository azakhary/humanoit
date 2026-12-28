import {gapPatch,skinGap} from './foot-shape-distance.js'
import {clamp,smooth} from '../math/mesh.js'
import {gapKeys,gapFactor} from './foot-shape-controls.js'

const influence=.85
const patches=new WeakMap()

// Use the same neighborhood to measure opposition and transport edits.
export function toeWebWeight(distance2){
  const d=distance2/.011**2
  return d<1?(1-d)**3:0
}

const travelLimit=.003
const reach=toeWebWeight(travelLimit**2)

// Discount the free contribution near an opposing ray, then normalize.
function shared(weight,opposing){
  return weight&&weight/(weight+(1-weight)*(1-opposing*opposing))
}

export function toeFold(parts,weight,opposing=0){
  let share=0
  for(const [,w] of parts)share=Math.max(share,w)
  // Ease out at the rigid flank. Only a wall within one closing step
  // can compete with that attachment, even in a fully weighted fold.
  const taper=smooth(influence,.775,share)
  return shared(weight,opposing)*shared(taper,smooth(reach,1,opposing))
}

// Extract non-shared skin triangles once. A face crossing the web is part
// of neither free surface. Keep local arrays small even for a full-body mesh.
function patchesFor(site,triangles){
  if(patches.has(site))return patches.get(site)
  const list=site.names.map(()=>({vertices:[],indices:[]}))
  const owners=new Map()
  for(const {k,parts} of site.vertices)for(const [d,w] of parts){
    if(w<influence)continue
    owners.set(k/3,{d,index:list[d].vertices.length})
    list[d].vertices.push(k)
  }
  for(let k=0;k<triangles.length;k+=3){
    const a=owners.get(triangles[k])
    if(!a)continue
    const b=owners.get(triangles[k+1]),c=owners.get(triangles[k+2])
    if(a.d===b?.d&&a.d===c?.d)list[a.d].indices.push(a.index,b.index,c.index)
  }
  const surfaces=list.map(({vertices,indices})=>gapPatch(vertices,indices))
  patches.set(site,surfaces)
  return surfaces
}

// Each free toe moves rigidly, so this one-dimensional inverse solve can
// remeasure a candidate analytically transformed surface without mutating
// the model. Nearest features can change while adjusting a single gap.
function separation(left,right,axis,factor){
  if(!left||!right)return 0
  let step=0,target,best=0,error=Infinity
  for(let i=0;i<7;i++){
    const {distance:dist,slope}=skinGap(left,right,axis,step)
    // Combined width, pulp and length settings may overlap before any
    // gap adjustment. Restore a small clearance before scaling the gap.
    if(!i&&dist<.00004){
      let lo=0,hi=.006
      const clearance=.0001*factor
      for(let n=0;n<12;n++){
        const mid=(lo+hi)*.5
        if(skinGap(left,right,axis,mid).distance<clearance)lo=mid
        else hi=mid
      }
      return hi
    }
    if(dist<1e-6)break
    target??=Math.max(Math.min(dist,.00004),dist*factor)
    const delta=target-dist
    if(Math.abs(delta)>=error)break
    error=Math.abs(delta)
    best=step
    if(error<.000002)break
    // No single closing step can cross the opposing surface. Cap large
    // openings to protect the shared web in widely splayed identities.
    const travel=clamp(delta/Math.max(.25,slope),-.85*dist,travelLimit)
    step=clamp(step+travel,-travelLimit,travelLimit)
    if(Math.abs(step-best)<1e-7)break
  }
  return best
}

export function applyToeGaps(site,c,positions,joints,across,triangles,fitted=false,temp){
  if(!(fitted||c.toeBaseFullness||c.footFat||c.toesLength||c.toesPulp||c.toesFullness||c.toeGapScale||gapKeys.some(key=>c[key])))return
  const surfaces=patchesFor(site,triangles).map(fit=>fit?.(positions))
  const offsets=[0],closing=[0]
  for(let i=0;i<gapKeys.length;i++){
    const factor=gapFactor(c,i)
    const step=separation(surfaces[i],surfaces[i+1],across,factor)
    offsets.push(offsets[i]+step)
    closing.push(closing[i]+Math.min(0,step))
  }
  // Integrate differences around a shared center so independent pair
  // changes preserve all other distances. Move the toe skeleton with its
  // skin. Only the web blends neighboring translations.
  function displacement(offsets){
    const center=offsets.reduce((sum,x)=>sum+x,0)/offsets.length
    return parts=>{
      if(!parts.length)return 0
      let weight=0,delta=0
      for(const [d,w] of parts){
        if(w>=influence)return offsets[d]-center
        weight+=w
        delta+=w*(offsets[d]-center)
      }
      return delta*smooth(0,influence,weight)/weight
    }
  }
  function move(p,k,shift){
    p[k]+=shift*across.x
    p[k+2]+=shift*across.z
  }
  const travel=displacement(offsets)
  for(const {k,parts} of site.vertices)if(parts.length)move(positions,k,travel(parts))
  for(const {k,parts} of site.joints)if(parts.length)move(joints,k,travel(parts))
  // Share only the closing displacement across opposing walls. Preserve
  // opening travel even when a different gap closes in the same edit.
  if(closing.at(-1)===0||!site.web?.length)return
  const compression=displacement(closing)
  // Prefer the attached side over almost stationary tissue when
  // transporting a large common translation through the crease.
  for(const {k,parts,attachment=1} of site.vertices){
    temp[k]=compression(parts)
    temp[k+1]=attachment
  }
  for(const {i,ids,weights,fold} of site.web){
    if(!fold)continue
    let shared=0,sum=0
    for(let a=0;a<ids.length;a++){
      const j=ids[a],w=weights[a]*temp[j+1]
      shared+=w*temp[j]
      sum+=w
    }
    move(positions,i,fold*(shared/sum-temp[i]))
  }
}
