// The main color of a garment color map times its dye, for the Layers list.
import {Color} from 'three'
import {surfaceFamily} from './definitions.js'
import {meshParts} from './project-geometry.js'
import {storedMap} from './stored-maps.js'
// Read the store directly, as the shader does.
import {tx} from '../app/project-library.js'

const linear=Float64Array.from({length:256},(_,i)=>new Color().setRGB(i/255,0,0,'srgb').r)
// Maps by URI. A dropped entry ignores the read which is still running.
const maps=new Map()
// What each garment was last drawn with, and the color which came of it.
const colors=new WeakMap()

const defaults={
  read:id=>tx('assets','readonly',t=>t.get(id)),
  async decode(blob){
    const bitmap=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'})
    try{
      // The shader draws only the dye for a larger map.
      if(bitmap.width>4096||bitmap.height>4096)throw Error('Map is too large')
      const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height))
      const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale))
      const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):
        Object.assign(document.createElement('canvas'),{width,height})
      const context=canvas.getContext('2d',{willReadFrequently:true})
      context.drawImage(bitmap,0,0,width,height)
      return context.getImageData(0,0,width,height)
    }finally{bitmap.close()}
  }
}

async function load(uri,entry,io){
  let blob
  if(uri.startsWith('data:'))blob=await (await fetch(uri)).blob()
  else{
    const bytes=await Promise.resolve(io.read(uri.slice(6,70))).catch(()=>null)
    if(!bytes){
      // It may be stored later, so a rebuilt panel reads again.
      entry.missing=true
      entry.waiting.clear()
      return
    }
    blob=new Blob([bytes],{type:'image/png'})
  }
  const pixels=await io.decode(blob)
  if(entry.dropped)return
  entry.pixels=pixels
  for(const ready of entry.waiting)ready()
  entry.waiting.clear()
}

// The materials which draw the garment, each with its mesh part if it has one.
function drawn(item){
  const parts=item.geometry&&meshParts(item.geometry)?.filter(part=>part.indices.length)
  if(parts?.length)return parts.map(part=>({part,material:item.regions[part.region]?.material}))
  const panels=item.pattern?.panels
  if(panels?.length)return panels.map(({id})=>({material:(item.regions[id]??item.regions.whole).material}))
  return [{material:item.regions.whole.material}]
}

// Samples the mesh parts, each weighted by its size on the garment.
function sampleParts(regions,{width,height},add){
  for(const {part:{positions:p,uv,indices},material:{rotation=0,mapScale=1}} of regions){
    const areas=new Float64Array(indices.length/3),solid=[]
    let total=0,sampled=0
    for(let t=0;t<areas.length;t++){
      const a=3*indices[3*t],b=3*indices[3*t+1],c=3*indices[3*t+2]
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      const i=p[c]-p[a],j=p[c+1]-p[a+1],k=p[c+2]-p[a+2]
      areas[t]=Math.hypot(y*k-z*j,z*i-x*k,x*j-y*i)/2
      if(areas[t]>0){solid.push(t);total+=areas[t]}
    }
    // Each part has its share of about 4000 triangles, however fine the others.
    const stride=Math.ceil(solid.length*regions.length/4000)
    for(let n=0;n<solid.length;n+=stride)sampled+=areas[solid[n]]
    // The UV transform of the shader. Maps repeat and v runs from the bottom.
    const angle=rotation*Math.PI/180,cos=Math.cos(angle)*mapScale,sin=Math.sin(angle)*mapScale
    const u=i=>(uv?.[2*i]??p[3*i])*.001,v=i=>(uv?.[2*i+1]??p[3*i+1])*.001
    const sample=(u,v,weight)=>{
      const s=cos*u-sin*v,t=sin*u+cos*v
      const x=Math.min(width-1,Math.floor((s-Math.floor(s))*width))
      const y=Math.min(height-1,Math.floor((1-t+Math.floor(t))*height))
      add(y*width+x,weight)
    }
    for(let n=0;n<solid.length;n+=stride){
      const t=solid[n],a=indices[3*t],b=indices[3*t+1],c=indices[3*t+2]
      const ax=u(a),ay=v(a),bx=u(b),by=v(b),cx=u(c),cy=v(c)
      // The longer the triangle is on the map, the finer it is cut: into k*k
      // equal triangles, each sampled at its middle.
      const side=Math.max(Math.hypot(bx-ax,by-ay),Math.hypot(cx-bx,cy-by),Math.hypot(ax-cx,ay-cy))
      const k=Math.min(16,Math.max(2,Math.ceil(4*side*mapScale)))
      const weight=areas[t]*total/sampled/(k*k)
      const at=(p,q)=>sample(ax+(bx-ax)*p+(cx-ax)*q,ay+(by-ay)*p+(cy-ay)*q,weight)
      for(let i=0;i<k;i++)for(let j=0;j<k-i;j++){
        at((i+1/3)/k,(j+1/3)/k)
        if(j<k-i-1)at((i+2/3)/k,(j+2/3)/k)
      }
    }
  }
}

// Weighted texels in 16 levels a channel. The result is the linear mean of
// the heaviest bin together with its neighbours.
function mainColor(pixels,regions){
  const {data,width,height}=pixels,bins=new Float64Array(4*4096)
  // The shader ignores the alpha of the map.
  function add(texel,weight){
    const o=4*texel
    const bin=4*((data[o]>>4)*256+(data[o+1]>>4)*16+(data[o+2]>>4))
    bins[bin]+=weight
    for(let c=0;c<3;c++)bins[bin+1+c]+=weight*linear[data[o+c]]
  }
  if(regions[0].part)sampleParts(regions,pixels,add)
  else for(let i=0;i<width*height;i++)add(i,1)
  let best=[0,0,0,0]
  for(let bin=0;bin<4096;bin++){
    if(!bins[4*bin])continue
    const sum=[0,0,0,0],r=bin>>8,g=bin>>4&15,b=bin&15
    for(let i=Math.max(0,r-1);i<=Math.min(15,r+1);i++)
      for(let j=Math.max(0,g-1);j<=Math.min(15,g+1);j++)
        for(let k=Math.max(0,b-1);k<=Math.min(15,b+1);k++)
          for(let c=0;c<4;c++)sum[c]+=bins[4*(i*256+j*16+k)+c]
    if(sum[0]>best[0])best=sum
  }
  return best[0]?best.slice(1).map(value=>value/best[0]):null
}

// Returns '#rrggbb' once the map has been read. Until then it starts one read,
// returns undefined and calls ready when the pixels arrive.
export function mapColor(item,ready,io=defaults){
  try{
    const {color,colorMap:uri,mapTone:toned}=item.regions.whole.material
    // With a tone the dye is the color. Jewelry is drawn as plain metal.
    if(toned||!uri||surfaceFamily(item)==='jewelry'||!uri.startsWith('data:')&&!storedMap('colorMap',uri))return
    const regions=drawn(item),inputs=[uri]
    for(const {material} of regions)inputs.push(material?.colorMap,material?.rotation,material?.mapScale)
    const used=()=>regions.filter(({material})=>material?.colorMap===uri)
    // Compared before the map lookup, so a cloned data URI is compared once.
    let cached=colors.get(item)
    if(cached&&!cached.entry.dropped&&cached.geometry===item.geometry&&cached.inputs.length===inputs.length&&
      cached.inputs.every((value,i)=>value===inputs[i]))cached.inputs=inputs
    else{
      if(!used().length)return
      let entry=maps.get(uri)
      if(!entry){
        const started=entry={waiting:new Set()}
        maps.set(uri,started)
        // An unreadable image stays in the cache and is not decoded again.
        load(uri,started,io).catch(error=>{
          started.failed=true
          started.waiting.clear()
          console.warn(error)
        })
      }
      colors.set(item,cached={entry,inputs,geometry:item.geometry})
    }
    const {entry}=cached
    if(!entry.pixels){
      if(!entry.failed&&!entry.missing)entry.waiting.add(ready)
      return
    }
    // The dye is not an input, so a dye drag does not sample again.
    if(cached.rgb===undefined){
      cached.rgb=null
      cached.rgb=mainColor(entry.pixels,used())
    }
    if(cached.rgb)return '#'+new Color(color).multiply(new Color().fromArray(cached.rgb)).getHexString()
  }catch(error){console.warn(error)}
}

// The main color of the color map of a garment, from its PNG bytes, as '#rrggbb'
// or null. No channel is 0, so that a black dye stays black.
export async function mapTone(item,bytes,decode=defaults.decode){
  const uri=item.regions.whole.material.colorMap
  const used=drawn(item).filter(({material})=>material?.colorMap===uri)
  if(!used.length)return null
  const rgb=mainColor(await decode(new Blob([bytes],{type:'image/png'})),used)
  if(!rgb)return null
  return '#'+new Color().fromArray(rgb).getHexString().replace(/../g,v=>v==='00'?'01':v)
}

// Drops the maps which these garments no longer name, and the missing ones.
export function keepMapColors(items){
  const named=new Set(items.map(item=>item.regions.whole.material.colorMap))
  for(const [uri,entry] of maps)if(entry.missing||!named.has(uri)){
    entry.dropped=true
    maps.delete(uri)
  }
}
