// Where the face of the GNM head is, for the shared skin and eye shaders.
// Those place lids, nose, lips and ears by position in one reference head.
// The neutral GNM head is carried into that frame by its own landmarks; the
// warp only addresses the shader and never moves the body.
import {sat,smooth} from '../portrait/surface.js'
import {groupVertices} from './format.js'
import {referenceChart} from './head/chart.js'
import {seam} from './head/places.js'

export function faceChart(data,{kept,triangles},anchor){
  const at=new Map(kept.map((id,i)=>[id,i]))
  const group=name=>groupVertices(data,name).filter(id=>at.has(id)).map(id=>at.get(id))
  const point=i=>[1000*anchor[3*i],1000*anchor[3*i+1]-1600,1000*anchor[3*i+2]]
  const place=referenceChart(id=>point(at.get(id)),data.folds)
  return {group,place,pointOf:i=>place(point(i)),bodyIds:at,
    lipBand:lipBand(anchor,triangles,point,group,[...seam,...seam.slice(1).map(id=>data.mirror[id])].map(id=>at.get(id)))}
}

// Depth of the dip in the middle of the upper lip's border, in millimetres.
const bow=1.1
function lipBand(anchor,triangles,point,group,seam){
  const out=new Float32Array(anchor.length)
  for(let i=0;i<out.length;i+=3)out[i]=-24
  const upper=new Set(group('upper_lip')),lower=new Set(group('lower_lip'))
  const lining=new Set(['mouth_sock','tongue','gums','teeth'].flatMap(group))
  const across=ids=>[...ids].map(point).sort((a,b)=>a[0]-b[0])
  const along=(row,x)=>{
    const after=row.findIndex(p=>p[0]>=x),k=after<0?row.length-1:Math.max(1,after)
    const [a,b]=[row[k-1],row[k]],t=sat((x-a[0])/Math.max(.01,b[0]-a[0]))
    return a.map((v,c)=>v+t*(b[c]-v))
  }
  const line=across(seam),corner=line.at(-1)[0]
  // Outer rims of the vermilion. The lip groups also hold the wet side behind
  // the seam, whose own edge is no rim.
  const rims=[new Set(),new Set()]
  for(let k=0;k<triangles.length;k+=3){
    const face=triangles.subarray(k,k+3)
    if(face.every(i=>upper.has(i)||lower.has(i)))continue
    for(const i of face)for(const [h,lip] of [upper,lower].entries()){
      if(!lip.has(i))continue
      const p=point(i),s=along(line,p[0]),apart=(h?-1:1)*(p[1]-s[1])
      if(p[2]>s[2]-1.5&&(apart>.9||Math.abs(p[0])>corner-1.5))rims[h].add(i)
    }
  }
  const [top,bottom]=rims.map(across)
  for(let i=0;i<anchor.length/3;i++){
    const p=point(i),x=Math.abs(p[0])
    if(lining.has(i)||x>corner+12||p[1]<-108||p[1]>-40||p[2]<118)continue
    const s=along(line,p[0]),above=!lower.has(i)&&(upper.has(i)||p[1]>s[1]),sign=above?1:-1
    // The published rim is almost straight under the nose, where the red dips.
    const edge=along(above?top:bottom,p[0])[1]-(above?bow*Math.exp(-((p[0]/2.7)**2)):0)
    out[3*i]=Math.min(sign*(edge-p[1]),corner+2.4-x)-Math.max(0,x-corner)
    out[3*i+1]=sign*Math.min(2,Math.max(0,sign*(p[1]-s[1]))/Math.max(1.3,Math.abs(edge-s[1])))
    out[3*i+2]=smooth(s[2]-5,s[2]-1,p[2])
  }
  return out
}
