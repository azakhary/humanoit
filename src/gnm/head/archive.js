// The face tools of src/head read a head from the slots of the MetaHuman archive: joints first,
// then the skin, the teeth and both eyes, each with a fixed first slot and room. Here the smaller
// GNM head is put into them. Its own vertices keep their numbers in the skin block, and the
// slots it has no use for lie far from any face, where no control reaches.
import {Matrix4,Vector4} from 'three'
import {HEAD,JOINTS,LEFT,RIGHT,LIDS,EYE} from '../../head/archive.js'
import {headPlaces} from '../../head/places.js'
import {faceLookup} from './landmarks.js'
import {between,block} from './places.js'
import {layout} from './layout.js'

const far=1000
// Head, upper arch, jaw hinge, lower arch, jaw skin, left and right eye.
const jointSlots=[84,697,698,787,804,86,87]
// Points of Sculpt that go by another name than their place in src/head/places.js.
const titles={bridge:'Nasal bridge',outerCorner:'Outer eye corner',innerCorner:'Inner eye corner',malar:'Cheekbone',midCheek:'Cheek',
  chinSide:'Chin width',cranialSide:'Cranial width',neckSide:'Neck width',occipitalSide:'Occipital width'}
export const slots={head:jointSlots[0],hinge:jointSlots[2],eyeLeft:jointSlots[5],eyeRight:jointSlots[6]}

// The tables of tables.js in those slots. They count the seven joints and then the vertices of
// a head, in centimetres, and stay at hand as template and charted.
export function toArchive(tables){
  const {left,right,count,head:H,joints:J}=layout,{native,mean,bindOrigin,mask,mirror,jointOf,parents,patches,sites}=tables
  const slot=new Int32Array(J+count),riders=[]
  jointSlots.forEach((s,i)=>{slot[i]=s})
  for(const [from,to,start] of [[0,H,0],[H,left,HEAD],[left,right,LEFT],[right,count,RIGHT]])
    for(let i=from;i<to;i++)slot[J+i]=JOINTS+start+i-from
  // An eye has one vertex more than there is room for. The one at its back goes without, and
  // rides on four others: an eye only ever moves, turns and grows as a whole.
  for(const [from,to] of [[left,right],[right,count]]){
    const at=(i,c)=>mean[3*(J+i)+c]
    const outermost=(c,sign)=>{let best=from;for(let i=from;i<to;i++)if(sign*at(i,c)>sign*at(best,c))best=i;return best}
    const back=outermost(2,-1),hold=[outermost(1,1),outermost(1,-1),outermost(0,1),outermost(2,1)]
    if(to-from!==EYE+1)throw Error('Unexpected GNM eye.')
    const share=new Vector4(at(back,0),at(back,1),at(back,2),1)
      .applyMatrix4(new Matrix4().set(...[0,1,2].flatMap(c=>hold.map(i=>at(i,c))),1,1,1,1).invert())
    slot[J+back]=-1
    for(let i=back+1;i<to;i++)slot[J+i]--
    riders.push([back,hold.map((i,k)=>[i,share.getComponent(k)])])
  }
  const spread=(values,size,first,blank=far)=>{
    const out=new Float32Array(3*size).fill(blank)
    for(let i=0;i<values.length/3;i++){
      const s=slot[first+i]-(first?JOINTS:0)
      if(s>=0)out.set(values.subarray(3*i,3*i+3),3*s)
    }
    return out
  }
  const packed=patches.map(p=>{
    const rows=Array.from(p.ids.keys()).filter(k=>slot[p.ids[k]]>=0),whole=rows.length===p.ids.length,n=p.ids.length
    const keep=field=>whole?field:Float32Array.from({length:3*rows.length*field.length/(3*n)},(_,k)=>
      field[3*n*Math.floor(k/(3*rows.length))+3*rows[Math.floor(k%(3*rows.length)/3)]+k%3])
    let pca
    return Object.defineProperty({...p,ids:Uint32Array.from(rows,k=>slot[p.ids[k]]),weights:Float32Array.from(rows,k=>p.weights[k]),keep},
      'pca',{get:()=>pca??=keep(p.pca)})
  })
  const strongest=new Uint8Array(HEAD),best=new Float32Array(HEAD)
  packed.forEach((p,index)=>{
    p.index=index
    p.row=new Int32Array(HEAD).fill(-1)
    p.ids.forEach((id,row)=>{
      const v=id-JOINTS
      if(v<0||v>=HEAD)return
      p.row[v]=row
      if(p.weights[row]>best[v]){best[v]=p.weights[row];strongest[v]=index}
    })
  })
  const skinIds=new Uint16Array(LIDS).fill(slots.head),tree=new Int32Array(JOINTS).fill(-1)
  jointOf.forEach((joint,i)=>{if(slot[J+i]>=0)skinIds[slot[J+i]-JOINTS]=jointSlots[joint]})
  parents.forEach((parent,i)=>{if(parent>=0)tree[jointSlots[i]]=jointSlots[parent]})
  const wide=new Float32Array(HEAD),opposite=Uint32Array.from({length:HEAD},(_,i)=>i)
  wide.set(mask);opposite.set(mirror)
  // What a change of the archive does to each vertex of the head.
  function own(change){
    const out=new Float32Array(3*count)
    for(let i=0;i<count;i++)if(slot[J+i]>=0)out.set(change.subarray(3*slot[J+i],3*slot[J+i]+3),3*i)
    for(const [i,holds] of riders)for(let c=0;c<3;c++)out[3*i+c]=holds.reduce((sum,[j,w])=>sum+w*out[3*j+c],0)
    return out
  }
  const labels=Object.fromEntries(Object.entries(between).map(([label,id])=>[id-block.first,label]))
  for(const [name,v] of Object.entries(sites))if(headPlaces[name])labels[v]=titles[name]??name[0].toUpperCase()+name.slice(1).replace(/[A-Z]/g,letter=>' '+letter.toLowerCase())
  return {...tables,template:mean,charted:native,
    mean:spread(mean,JOINTS+LIDS,0,0),native:spread(native,LIDS,J),bindOrigin:spread(bindOrigin,JOINTS,0,0),
    mask:wide,mirror:opposite,parents:tree,skinIds,skinOffsets:Uint32Array.from({length:LIDS+1},(_,i)=>i),skinWeights:new Float32Array(LIDS).fill(1),
    patches:packed,byName:Object.fromEntries(packed.map(p=>[p.id,p])),strongest,best,
    labels,...faceLookup(sites,mirror),fit:Float32Array.of(1,0,0,0,0,1,0,0,0,0,1,0),
    face:person=>tables.face(person).map(({offsets,...rest},k)=>({...rest,offsets:packed[k].keep(offsets)})),
    archive:{own,skin:points=>spread(points,HEAD,J,.01*far)}}
}
