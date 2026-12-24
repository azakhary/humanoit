// How the heads of people differ, told in what a saved person holds. Google's identity
// sampler draws people of both sexes and four regions as weights of the components of its
// head model. The body has other components, so each way people differ is fitted here by
// those of the body and by points of the skin.
import asset from '../src/gnm/foot-asset.json' with {type:'json'}
import {extent,smooth} from '../src/math/mesh.js'
import {unpackArchive} from '../src/gnm/format.js'
import {buildMesh} from '../src/gnm/mesh.js'
import {shapeCheeks} from '../src/gnm/head/cheek-form.js'
import {referenceChart} from '../src/gnm/head/chart.js'
import {nearEye} from '../src/gnm/head/eye-form.js'
import {openEyes} from '../src/gnm/head/open-eyes.js'
import {layout,published} from '../src/gnm/head/layout.js'
import {createTables} from '../src/gnm/head/tables.js'
import {backward,cholesky,forward} from '../src/gnm/likeness/cholesky.js'
import {normal} from '../src/gnm/likeness/people.js'
import {pointCount,shapeCount} from '../src/gnm/likeness/person.js'
import {reader} from './gnm-convert.mjs'

const sexes=2,regions=4,draws=1500
// Metres of error on the skin worth one unit of a component, and one millimetre of a point.
const cost={shape:1e-5,point:1e-5}
// Points move skin alone. Eyeballs and teeth follow the components, which must take them
// where the skin goes, or eyes bulge and teeth push the lips out.
const inner=2

function decoder(npz){
  const read=reader(npz,'GNM identity sampler'),[latent]=read('latent_dim').data
  const layers=read('activations').data.map((activation,i)=>{
    const {data:kernel,shape:[from,to]}=read('kernel_'+i)
    return {kernel,bias:read('bias_'+i).data,from,to,cut:activation==='relu'}
  })
  if(layers[0].from!==latent+sexes+regions)throw Error('Unexpected GNM identity sampler.')
  return {latent,draw(input){
    for(const {kernel,bias,from,to,cut} of layers){
      const out=Float64Array.from(bias)
      for(let i=0;i<from;i++)if(input[i])for(let j=0;j<to;j++)out[j]+=input[i]*kernel[i*to+j]
      input=cut?out.map(v=>Math.max(0,v)):out
    }
    return input
  }}
}

// The middle of every group and the spread within them, as a factor, for the first K
// components. The sampler keeps the leading components to half of the spread that the
// published ones have, so each is brought back to it.
function spreadOf({latent,draw},K){
  const random=normal(20260727),groups=[]
  for(let sex=0;sex<sexes;sex++)for(let region=0;region<regions;region++)groups.push(Array.from({length:draws},()=>{
    const input=new Float64Array(latent+sexes+regions)
    for(let i=0;i<latent;i++)input[i]=random()
    input[latent+sex]=input[latent+sexes+region]=1
    return draw(input).subarray(0,K)
  }))
  const mean=list=>Float64Array.from({length:K},(_,k)=>list.reduce((s,z)=>s+z[k],0)/list.length)
  const middles=groups.map(mean),centre=mean(middles),total=groups.length*draws
  const scale=centre.map((m,k)=>1/Math.sqrt(groups.flat().reduce((s,z)=>s+(z[k]-m)**2,0)/total))
  const factor=new Float64Array(K*K),d=new Float64Array(K)
  groups.forEach((list,g)=>{for(const z of list){
    for(let k=0;k<K;k++)d[k]=(z[k]-middles[g][k])*scale[k]
    for(let i=0;i<K;i++)for(let j=0;j<=i;j++)factor[i*K+j]+=d[i]*d[j]/total
  }})
  if(!cholesky(factor,K))throw Error('Unexpected GNM identity sampler.')
  return {factor,middles:middles.map(m=>{const out=m.map((v,k)=>(v-centre[k])*scale[k]);forward(factor,K,out);return out})}
}

// samplerNpz draws weights of the components in head, {names, basis, map} with the body
// vertex of every vertex of its mesh.
export function describePeople(samplerNpz,{names,basis,map},bodyBytes){
  const data=shapeCheeks(openEyes(unpackArchive(bodyBytes))),{template}=data
  const point=id=>[0,1,2].map(c=>1000*template[3*id+c]-(c===1?1600:0))
  // The face of the app is charted on a body that stands on its soles.
  const [sole]=extent(buildMesh(data,asset).template),standing=id=>point(id).map((v,c)=>c===1?v-1000*sole:v)
  const db=createTables(data,referenceChart(standing,data.folds)),V=basis.length/3/names.length
  const K=names.filter(name=>name.startsWith('head_')).length,inHead=new Map(Array.from(map,(id,i)=>[id,i]))
  // Lids are told by the eye form, and the neck eases into that of the body.
  const skin=Array.from(db.seam,(d,i)=>[i,published[i],smooth(4,38,d)*smooth(8,100,d),1])
    .filter(([i,id,w])=>i%2===0&&w>0&&!nearEye(point(id).map((v,c)=>c?v:Math.abs(v))))
  const within=Array.from(published,(id,i)=>[i,id,1,inner]).filter(([i,id])=>i>=layout.head&&i%4===0&&inHead.has(id))
  const marks=[...skin,...within],n=marks.length,row=new Map(marks.map(([i],k)=>[i,k])),S=shapeCount+3*pointCount
  // What one unit of each stored number does to the marks, in metres.
  const held=i=>i<layout.head?db.mask[i]:1
  const stored=Array.from({length:shapeCount},(_,s)=>{
    const moved=db.person({shape:Float64Array.from({length:shapeCount},(_,k)=>+(k===s)),eyes:{}})
    return Float64Array.from({length:3*n},(_,k)=>{const [i]=marks[Math.floor(k/3)];return .01*held(i)*moved[3*(layout.joints+i)+k%3]})
  })
  for(const {ids,weights} of db.places())for(let c=0;c<3;c++){
    const out=new Float64Array(3*n)
    ids.forEach((i,k)=>{if(row.has(i))out[3*row.get(i)+c]=.001*db.mask[i]*weights[k]})
    stored.push(out)
  }
  for(const field of stored)for(let i=0;i<field.length;i++)field[i]*=marks[Math.floor(i/3)][3]
  const {factor,middles}=spreadOf(decoder(samplerNpz),K)
  const wanted=Array.from({length:K},(_,k)=>Float64Array.from({length:3*n},(_,i)=>{
    const [,id,w,weight]=marks[Math.floor(i/3)]
    return weight*w*basis[3*(k*V+inHead.get(id))+i%3]
  }))
  const dot=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s}
  const H=new Float64Array(S*S)
  for(let i=0;i<S;i++){for(let j=0;j<=i;j++)H[i*S+j]=dot(stored[i],stored[j]);H[i*S+i]+=skin.length*(i<shapeCount?cost.shape:cost.point)**2}
  if(!cholesky(H,S))throw Error('The GNM head cannot hold these people.')
  const told=wanted.map(field=>{const b=Float64Array.from(stored,s=>dot(s,field));forward(H,S,b);backward(H,S,b);return b})
  // Ways that are independent of each other within a group.
  const ways=new Float32Array(K*S)
  for(let k=0;k<K;k++)for(let i=0;i<S;i++){let v=0;for(let j=k;j<K;j++)v+=factor[j*K+k]*told[j][i];ways[k*S+i]=v}
  return {ways,groups:Float32Array.from(middles.flatMap(m=>[...m]))}
}
