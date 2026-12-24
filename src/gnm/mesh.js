// The mesh of the body: the published one with the toed foot of foot-asset.json below the
// ankle loops, where GNM has none, and with a finer mesh of the fingers and lids. New vertices
// of a foot follow body shape through the GNM foot vertices they stand on.
import {splitQuads,settle} from './refine.js'
import {unrollFoot} from './layout.js'

const loopSize=36
const sigma=.008

// Whatever a finger joint moves in the published rig.
function fingerVertices(data){
  const joints=data.deformNames.map(name=>/_hand_\w+_\d$/.test(name))
  return Array.from({length:data.template.length/3},(_,v)=>{
    for(let h=data.skinOffsets[v];h<data.skinOffsets[v+1];h++)if(joints[data.skinJoints[h]])return true
    return false
  })
}

export function buildMesh(data,asset){
  const vertexCount=data.template.length/3
  const added=asset.positions.length/3
  const removed=new Set(asset.removedVertices)
  const sides=[1,-1].map(sign=>{
    const map=i=>sign>0?i:data.mirror[i]
    return {sign,loop:asset.loop.map(map),removed:new Set([...removed].map(map))}
  })
  const combined=new Int32Array(vertexCount).fill(-1)
  const kept=[]
  for(let i=0;i<vertexCount;i++){
    if(sides.some(s=>s.removed.has(i)))continue
    combined[i]=kept.length
    kept.push(i)
  }
  const newStart=sides.map((_,h)=>kept.length+h*added)
  const joined=kept.length+2*added
  const quads=[],published=[]
  for(let f=0;f<data.quads.length;f+=4){
    const quad=Array.from(data.quads.subarray(f,f+4),i=>combined[i])
    if(!quad.every(i=>i>=0))continue
    quads.push(...quad)
    published.push(f/4)
  }
  const finger=fingerVertices(data)
  const refined=splitQuads(quads,[quad=>quad.some(i=>finger[kept[i]]),quad=>quad.some(i=>data.lids?.has(kept[i]))],joined)
  const count=joined+refined.vertices.count,lidStart=refined.starts[1]
  const template=new Float32Array(3*count)
  for(const [k,i] of kept.entries())template.set(data.template.subarray(3*i,3*i+3),3*k)
  const bindings=sides.map(side=>{
    const candidates=[...side.removed,...side.loop]
    return function bind(p){
      const chosen=[]
      for(const i of candidates){
        const d=(data.template[3*i]-p[0])**2+(data.template[3*i+1]-p[1])**2+(data.template[3*i+2]-p[2])**2
        if(chosen.length===10&&d>=chosen[9][1])continue
        const at=chosen.findIndex(c=>d<c[1])
        chosen.splice(at<0?chosen.length:at,0,[i,d])
        if(chosen.length>10)chosen.pop()
      }
      const base=chosen[0][1]
      const weights=chosen.map(([,d])=>Math.exp(-(d-base)/(sigma*sigma)))
      const sum=weights.reduce((a,b)=>a+b,0)
      return {ids:chosen.map(([i])=>i),weights:weights.map(w=>w/sum)}
    }
  })
  const bound=[]
  for(const [h,side] of sides.entries()){
    for(let v=0;v<added;v++){
      const p=[side.sign*asset.positions[3*v],asset.positions[3*v+1],asset.positions[3*v+2]]
      template.set(p,3*(newStart[h]+v))
      // The first stored vertices halve the edges of the ankle loop.
      bound.push(v<loopSize?{ids:[side.loop[v],side.loop[(v+1)%loopSize]],weights:[.5,.5]}:bindings[h](p))
    }
  }
  const index=(h,j)=>j<loopSize?combined[sides[h].loop[j]]:newStart[h]+j-loopSize
  settle(refined.vertices,template)
  // Every corner comes with its texture coordinates.
  const triangles=[],coordinates=[]
  const corners=(poly,uv,order)=>{for(const k of order){triangles.push(poly[k]);coordinates.push(...uv[k])}}
  const fan=(poly,uv)=>{for(let k=1;k+1<poly.length;k++)corners(poly,uv,[0,k,k+1])}
  const between=(a,b)=>a.map((v,c)=>(v+b[c])/2)
  const quadUv=f=>[0,2,4,6].map(k=>Array.from(data.quadUvs.subarray(2*published[f/4]*4+k,2*published[f/4]*4+k+2)))
  const unrolled=unrollFoot(asset,sides[0].loop.map(i=>Array.from(data.template.subarray(3*i,3*i+3))))
  for(let h=0;h<2;h++){
    for(let f=0;f<asset.faces.length;f+=4){
      const face=asset.faces.slice(f,f+4).map(j=>index(h,j)),uv=unrolled(f).map(([u,v])=>[h?1.5-u:u,v])
      if(h)fan(face.reverse(),uv.reverse())
      else fan(face,uv)
    }
  }
  const midpoints=new Map()
  for(const [h,side] of sides.entries())for(let k=0;k<loopSize;k++){
    const a=side.loop[k],b=side.loop[(k+1)%loopSize]
    midpoints.set(a<b?a+'/'+b:b+'/'+a,index(h,loopSize+k))
  }
  for(let f=0;f<quads.length;f+=4){
    if(refined.split.has(f))continue
    const poly=[],uv=[],own=quadUv(f)
    let seam=-1
    for(let k=0;k<4;k++){
      const [a,b]=[quads[f+k],quads[f+(k+1)%4]].map(i=>kept[i])
      poly.push(quads[f+k]);uv.push(own[k])
      const mid=midpoints.get(a<b?a+'/'+b:b+'/'+a)??refined.midpoint(quads[f+k],quads[f+(k+1)%4])
      if(mid!==undefined){seam=poly.length;poly.push(mid);uv.push(between(own[k],own[(k+1)%4]))}
    }
    const turned=row=>seam<0?row:[...row.slice(seam),...row.slice(0,seam)]
    fan(turned(poly),turned(uv))
  }
  // Multisampled Direct3D on NVIDIA (driver 610.88) shades some pairs of small triangles
  // white when the halves of a quad follow each other, so all first halves come first.
  const fine=[...refined.split].flatMap(f=>{
    const own=quadUv(f),mids=own.map((p,k)=>between(p,own[(k+1)%4])),centre=between(mids[0],mids[2])
    return own.map((p,k)=>[p,mids[k],centre,mids[(k+3)%4]])
  })
  for(const half of [[0,1,2],[0,2,3]])refined.faces.forEach((face,n)=>corners(face,fine[n],half))
  const joints=[]
  for(const [h,side] of sides.entries())for(const [name,p] of Object.entries(asset.joints)){
    const q=[side.sign*p[0],p[1],p[2]]
    joints.push({name:name+(h?'_r':'_l'),template:q,...bindings[h](q)})
  }
  function follow(shaped,{ids,weights},out,at){
    for(let n=0;n<ids.length;n++){
      const i=3*ids[n],w=weights[n]
      for(let c=0;c<3;c++)out[at+c]+=w*(shaped[i+c]-data.template[i+c])
    }
  }
  // Shaped GNM vertices to shaped combined vertices.
  function apply(shaped,out=new Float32Array(3*count)){
    for(const [k,i] of kept.entries())out.set(shaped.subarray(3*i,3*i+3),3*k)
    out.set(template.subarray(3*kept.length),3*kept.length)
    for(const [n,binding] of bound.entries())follow(shaped,binding,out,3*(kept.length+n))
    return settle(refined.vertices,out)
  }
  // The new vertices of the lids, of an array with three values per vertex.
  const settleLids=values=>settle(refined.vertices,values,lidStart)
  // The published neighbour of a new vertex, or the vertex itself.
  const coarseOf=i=>i<joined?i:refined.vertices.parents[i-joined][0]
  function footJoints(shaped){
    return Object.fromEntries(joints.map(joint=>{
      const p=joint.template.slice()
      follow(shaped,joint,p,0)
      return [joint.name,p]
    }))
  }
  return {count,quads,refined:refined.vertices,lidStart,firstLid:joined+lidStart,settleLids,coarseOf,kept,combined,added,newStart,sides,template,triangles:Uint32Array.from(triangles),coordinates:Float32Array.from(coordinates),apply,footJoints}
}
