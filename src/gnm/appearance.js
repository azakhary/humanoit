// What the shared skin shader reads per vertex of this body, in its reference frame.
import {BufferAttribute} from 'three'
import {normals} from '../math/mesh.js'
import {complexion} from './complexion.js'
import {createFootTint} from './foot-study.js'
import {skinOptics} from './optics.js'

export function skinAppearance({rig,rest,canonical,triangles,shade,nailTone,chart,head}){
  const anchor=rest.positions,normal=normals(anchor,triangles,new Float32Array(anchor.length))
  // Hands and feet keep the reference stance their colour charts use.
  const form=Float32Array.from(canonical.anchor)
  for(let i=0;i<rig.mesh.count;i++)if(anchor[3*i+1]>1.4)form.set(chart.pointOf(i).map((v,c)=>(v+(c===1?1600:0))*.001),3*i)
  const colours=complexion({rig,rest,normal,form,shade,nailTone,chart,head})
  const optics=skinOptics(anchor,normal,triangles,shade),occlusion=Uint8Array.from({length:2*rig.mesh.count},(_,k)=>shade[3*(k>>1)+k%2])
  return {form,lipBand:chart.lipBand,features:colours.features,skinTint:colours.skinTint,
    maps:()=>[new BufferAttribute(optics,2),new Response(occlusion)],
    painter:()=>colours.painter(createFootTint(anchor))}
}
