import {layerTree} from './cloth-contact.js'
import {advanceContact,radialEnvelope,resetContactHistory} from './garment-motion-contact.js'

const versions=new WeakMap(),buffers=new WeakMap()
function contactTree(surface){
  const tree=layerTree(surface)
  if(surface.geometryVersion==null||versions.get(tree)!==surface.geometryVersion){
    tree.refit()
    versions.set(tree,surface.geometryVersion)
  }
  return tree
}

export function resetLayerContact(target){
  resetContactHistory(target)
  buffers.delete(target)
}

// Sweep inward from outside. Open hems remain open.
export function solveLayerContact(target,colliders,options={}){
  if(!colliders.length)return resetLayerContact(target)
  const {positions:p,directions:normal,topology:{offsets,neighbors},indices:t,mobility}=target
  const {reach=.045,gap=.002,passes=4,preview,joints,bindings,active}=options
  const count=p.length/3,trees=colliders.map(contactTree)
  const gaps=colliders.map(s=>gap+(target.halfThickness??0)+(s.halfThickness??0))
  let work=buffers.get(target)
  if(!work||work.lift.length!==count){
    work={lift:new Float32Array(count),temp:new Float32Array(count)}
    buffers.set(target,work)
  }
  const {lift,temp}=work
  function probe(px,py,pz,x,y,z,range=reach,targets=trees){
    const length=Math.hypot(x,y,z)
    if(length<.25)return 0
    const dx=x/length,dy=y/length,dz=z/length
    let required=0
    for(let k=0;k<targets.length;k++){
      const tree=targets[k],gap=gaps[k]
      const travel=tree.sweep(px+dx*range,py+dy*range,pz+dz*range,
        -dx*(range+gap),-dy*(range+gap),-dz*(range+gap),0)
      required=Math.max(required,(1-travel)*(range+gap)/length)
    }
    return required
  }
  function sample(){
    for(let i=0;i<count;i++){
      const j=3*i
      lift[i]=Math.max(lift[i],probe(p[j],p[j+1],p[j+2],normal[j],normal[j+1],normal[j+2]))
    }
    // A narrow rolled edge can pass between all three vertex probes.
    for(let k=0;k<t.length;k+=3){
      const a=3*t[k],b=3*t[k+1],c=3*t[k+2]
      const d=probe((p[a]+p[b]+p[c])/3,(p[a+1]+p[b+1]+p[c+1])/3,(p[a+2]+p[b+2]+p[c+2])/3,
        (normal[a]+normal[b]+normal[c])/3,(normal[a+1]+normal[b+1]+normal[c+1])/3,
        (normal[a+2]+normal[b+2]+normal[c+2])/3)
      if(d>0)for(let j=k;j<k+3;j++)lift[t[j]]=Math.max(lift[t[j]],d)
    }
  }
  lift.fill(0)
  if(bindings&&joints)radialEnvelope(target,joints,bindings,probe,lift)
  sample()
  advanceContact(target,colliders,preview,lift,probe,active)
  for(let round=0;round<2;round++){
    if(round){
      lift.fill(0)
      sample()
    }
    if(mobility)for(let i=0;i<count;i++)if(!mobility[i])lift[i]=0
    if(!lift.some(d=>d>1e-7))break
    // Smooth only the displacement. Reapply the measured lower bound on
    // every pass so smoothing cannot pull the surface back through a seam.
    for(let pass=0;pass<passes;pass++){
      const from=pass%2?temp:lift,to=pass%2?lift:temp
      for(let i=0;i<count;i++){
        const lo=offsets[i],hi=offsets[i+1]
        let sum=0,peak=0
        for(let k=lo;k<hi;k+=2){
          const d=from[neighbors[k]]
          sum+=d
          peak=Math.max(peak,d)
        }
        to[i]=mobility&&!mobility[i]?0:hi===lo?from[i]:Math.max(from[i],.5*peak+sum/(hi-lo))
      }
    }
    if(passes%2)lift.set(temp)
    for(let i=0;i<count;i++){
      if(!lift[i])continue
      for(let j=3*i;j<3*i+3;j++)p[j]+=normal[j]*lift[i]
    }
  }
}
