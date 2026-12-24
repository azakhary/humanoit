// The edge of the lids. The published lower lid runs down to the eyeball in one
// slope; a real one ends in a flat, moist margin about two millimetres deep, with
// the lashes on its outer edge.
import {smooth} from '../../math/mesh.js'
import {bell} from './eye-form.js'

const depth=.00055,rise=.00032

// Distance to a polyline of vertices, and the share of its length at that place.
function toLine(points,row,at){
  let best=Infinity,share=0
  for(let k=1;k<row.length;k++){
    const a=3*row[k-1],b=3*row[k]
    const d=[0,1,2].map(c=>points[b+c]-points[a+c]),e=[0,1,2].map(c=>at[c]-points[a+c])
    const t=Math.max(0,Math.min(1,(d[0]*e[0]+d[1]*e[1]+d[2]*e[2])/(d[0]**2+d[1]**2+d[2]**2)))
    const gap=Math.hypot(e[0]-t*d[0],e[1]-t*d[1],e[2]-t*d[2])
    if(gap<best){best=gap;share=(k-1+t)/(row.length-1)}
  }
  return [best,share]
}

// template is the skin of the head at rest; lash and water hold the outer and inner
// edge of both lids for the right and the left eye, flesh how far a vertex belongs to
// the pink body in the corner by the nose.
export function lidMargins(template,lash,water,centres,flesh){
  const ids=[],rows=[],tint=[]
  for(let i=0;i<template.length;i+=3){
    const h=template[i]<0?0:1,at=[template[i],template[i+1],template[i+2]],from=at.map((v,c)=>v-centres[h][c])
    const reach=Math.hypot(...from)
    if(from[2]<0||reach>.0215)continue
    const [outer,share]=toLine(template,lash[h][1],at),[inner]=toLine(template,water[h][1],at)
    const [above]=toLine(template,water[h][0],at),[top]=toLine(template,lash[h][0],at)
    const w=bell(outer/.0013)*smooth(0,.0009,inner)*smooth(.0148,.0154,reach)*smooth(0,.16,share)*smooth(1,.68,share)
    if(w>.01){
      ids.push(i/3)
      rows.push(...from.map((v,c)=>w*(depth*v/reach+(c===1?rise:0))))
    }
    // Moist tissue: the margin, the flesh by the nose, and all that lies behind them.
    const edge=Math.min(inner,above),skin=Math.min(outer,top)
    const wet=reach<.0149?1:smooth(.0011,.0002,edge)*smooth(0,.0007,skin)
    const pink=flesh.get(i/3)??0,red=wet*(1-pink)
    if(red+pink>.02)tint.push([i/3,1-.04*red,1-.38*red-.3*pink,1-.42*red-.3*pink])
  }
  return {ids:Uint32Array.from(ids),rows:Float32Array.from(rows),tint}
}
