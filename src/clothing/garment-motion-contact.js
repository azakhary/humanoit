import {layerTree} from './cloth-contact.js'

// Sample the radial envelope on demand at the actual vertex angle and height.
// The open crotch and inward-facing folds stay with the local normal solver.
export function radialEnvelope(target,q,bindings,probe,lift){
  const {positions:p,directions:n}=target
  for(let i=0;i<lift.length;i++){
    const binding=bindings[i]
    if(!binding)continue
    const {boneStart:a,boneEnd:b,other,minT=0,maxT=1,weight=1,region}=binding,j=i*3
    if(a<0||b<0||!weight||(region&&target.regions&&!(region&target.regions)))continue
    const x=q[b]-q[a],y=q[b+1]-q[a+1],z=q[b+2]-q[a+2]
    const d=x*x+y*y+z*z
    if(!(d>1e-6))continue
    let u=p[j]-q[a],w=p[j+1]-q[a+1],s=p[j+2]-q[a+2]
    const t=(u*x+w*y+s*z)/d
    if(t<minT||t>maxT)continue
    u-=t*x;w-=t*y;s-=t*z
    const r=Math.hypot(u,w,s)
    if(r<.015)continue
    u/=r;w/=r;s/=r
    const alignment=u*n[j]+w*n[j+1]+s*n[j+2]
    if(alignment<.8)continue
    // Avoid extending a deep probe toward the opposite leg.
    if(other>=0&&u*(q[other]-q[a])+w*(q[other+1]-q[a+1])+s*(q[other+2]-q[a+2])>.02)continue
    const depth=probe(p[j],p[j+1],p[j+2],u,w,s,Math.min(.09,r*.85))
    if(depth>0)lift[i]=Math.max(lift[i],depth*weight/alignment)
  }
}

function interpolate(out,a,b,t){
  for(let i=0;i<out.length;i++)out[i]=a[i]+(b[i]-a[i])*t
}

// Keep independent copies because the decoder overwrites its position buffers.
// Never mutate a displayed mesh or refit its live BVH to an intermediate pose.
const histories=new WeakMap()
export function resetContactHistory(target){histories.delete(target)}

export function advanceContact(target,layers,preview,lift,probe,active){
  const index=preview?.contactFrame,fps=preview?.contactFps
  if(!Number.isFinite(index)||!(fps>0))return resetContactHistory(target)
  const {positions:p,directions:n}=target
  let h=histories.get(target)
  if(!h||h.preview!==preview||h.fps!==fps||h.indices!==target.indices||h.version!==target.layerVersion||
    h.layers.length!==layers.length||layers.some((s,i)=>h.layers[i].surface!==s||
      h.layers[i].indices!==s.indices||h.layers[i].version!==s.layerVersion)){
    h={preview,fps,indices:target.indices,version:target.layerVersion,p:p.slice(),n:n.slice(),lift:lift.slice(),
      layers:layers.map(surface=>({surface,version:surface.layerVersion,indices:surface.indices,
        positions:surface.positions.slice(),previous:surface.positions.slice()}))}
    histories.set(target,h)
  }
  const delta=index-h.index
  if(delta>=0&&delta<=1){
    const decay=Math.exp(-delta/(fps*.06))
    for(let i=0;i<lift.length;i++)lift[i]=Math.max(lift[i],h.lift[i]*decay)
    let travel=0
    if(delta>0)for(let j=0;j<p.length;j+=3){
      if(active&&!active[j/3])continue
      travel=Math.max(travel,Math.abs(p[j]-h.p[j]),Math.abs(p[j+1]-h.p[j+1]),Math.abs(p[j+2]-h.p[j+2]))
    }
    if(delta>0)for(const layer of h.layers){
      const now=layer.surface.positions
      for(let j=0;j<now.length;j++)travel=Math.max(travel,Math.abs(now[j]-layer.previous[j]))
    }
    const steps=Math.min(4,Math.ceil(travel/.012))
    for(let k=1;k<steps;k++){
      const t=k/steps
      const trees=h.layers.map(layer=>{
        interpolate(layer.positions,layer.previous,layer.surface.positions,t)
        const tree=layerTree(layer)
        tree.refit()
        return tree
      })
      const weight=Math.exp(-(1-t)*delta/(fps*.06))
      for(let i=0;i<lift.length;i++){
        if(active&&!active[i])continue
        const j=3*i
        const amount=probe(h.p[j]*(1-t)+p[j]*t,h.p[j+1]*(1-t)+p[j+1]*t,h.p[j+2]*(1-t)+p[j+2]*t,
          h.n[j]*(1-t)+n[j]*t,h.n[j+1]*(1-t)+n[j+1]*t,h.n[j+2]*(1-t)+n[j+2]*t,undefined,trees)
        lift[i]=Math.max(lift[i],amount*weight)
      }
    }
  }
  h.index=index;h.p.set(p);h.n.set(n);h.lift.set(lift)
  for(const layer of h.layers)layer.previous.set(layer.surface.positions)
}
