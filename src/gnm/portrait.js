// The GNM head as the surface that eyes, teeth, lashes, brows, beard and hair are
// fitted to in src/portrait and src/hair-studio. The chart says where on this skin
// each of them belongs. A worn head lies in the frame of the reference head.
import {topology} from '../math/mesh.js'
import {rims,waterlines} from './head/places.js'

export function portraitSurface(head){
  const {sites,mirrorVertex:mirror,mesh:{triangles}}=head
  // The visible edge of the upper lid and the moist inner edge of the lower one.
  const edges=[rims[0],waterlines[1]].map(row=>row.map(head.vertexOf))
  const skull=[sites.malar,mirror(sites.malar),sites.forehead,sites.bridge]
  return {
    head,anchor:head.chart,triangles,topology:topology(head.vertexCount,triangles),
    lids:head.lids,lips:head.lips,rims:[edges.map(row=>row.map(mirror)),edges],eyeOrigins:head.eyeOrigins,
    skull,crown:sites.crown,earlobe:sites.earlobe,
    // The white of an eye in twelve photos is a little darker than the shared pigment and less blue.
    white:[.925,.945,.85],tearRipple:.12,
    // The skin by the lashes of this body spreads as the lid unrolls.
    lidUnroll:.85,
    // The corners of this mouth lie right above the fold that runs down from them. At full
    // strength the fold across the chin would close it to a square.
    chinFade:.8,
    wear:wearSkin({start:3*head.offset,size:head.chart.length,skull}),
    // The whole body with its head in the frame of the reference head.
    onBody(positions){
      const out=positions.slice()
      out.set(head.chart,3*head.offset)
      return out
    }
  }
}
// The head and the skin of a model on that surface. size is the length of the skin and start
// where it begins in an array of the whole body.
export function wearSkin({start,size,skull}){
  const shown=new WeakMap()
  function dress({surface,...source},key){
    if(!shown.has(key))shown.set(key,{...source,...surface})
    return shown.get(key)
  }
  return m=>{
    const source=m.head??m.rest?.head
    return {head:source&&dress(source,source),positions:m.positions.subarray(start,start+size),skull}
  }
}
// The same surface as numbers, for the hair of a recorded frame in a worker.
export function packPortrait({portrait:{anchor,triangles,skull,crown,earlobe},head}){
  return {anchor,triangles,skull,crown,earlobe,start:3*head.offset,size:anchor.length}
}
