// The GNM head in the form the face tools of src/head work on: regions with their
// own shape bases, named places, handles, a neck fade and a rest frame. The shapes
// come from the published face components.
import {smooth} from '../../math/mesh.js'
import {groupVertices} from '../format.js'
import {createComponents,modeCount,reflected} from './components.js'
import {joints,layout,published,range} from './layout.js'
import {block,sites,sculpted,handles,between} from './places.js'
import {regionNames,regionShares} from './regions.js'
import {channels} from './channels.js'
import {spreadPlaces} from '../likeness/places.js'
import {pointCount} from '../likeness/person.js'

// Where the jaw turns, in millimetres around the middle between the ear canals.
const hinge=[0,-22,42]

// These controls answer more readily here than on the reference head they were
// written for. The factor brings their named places back to the same travel.
const strength={browArch:.4,eyeTilt:.6,eyeOpen:.36,eyeWidth:.45,bridge:.5,noseLength:.72,noseDepth:.8,tipAngle:.66,cheekVolume:.62,
  mouthWidth:.7,upperLip:.7,lowerLip:.7,cornerLift:.6,jawWidth:.75,jawHeight:.7,chinLength:.85,chinDepth:.9,chinWidth:.5,earSize:1.4}

export function createTables(data,chart){
  const {head:H,left,count}=layout,size=layout.joints+count
  const at=(p,i,c)=>p[3*i+c]
  const joint=name=>{const i=3*data.jointNames.indexOf(name);return [0,1,2].map(c=>data.templateJoints[i+c]*100)}
  // Millimetres in the frame of the chart, with height relative to 1.6 m.
  const local=i=>[0,1,2].map(c=>1000*at(data.template,i,c)-(c===1?1600:0))
  const charted=Array.from(published,i=>chart(local(i)))
  const upper=range(block.upperTeeth),lower=range(block.lowerTeeth)
  const front=list=>list.reduce((best,i)=>at(data.template,i,2)>at(data.template,best,2)?i:best)
  const jointAt=[joint('head').map((v,c)=>10*v-(c===1?1600:0)),local(front(upper)),hinge,local(front(lower)),hinge,
    ...['left_eye','right_eye'].map(name=>joint(name).map((v,c)=>10*v-(c===1?1600:0)))]
  const mean=new Float32Array(3*size),native=new Float32Array(3*count),bindOrigin=new Float32Array(3*layout.joints)
  const write=(out,i,p)=>p.forEach((v,c)=>{out[3*i+c]=(v+(c===1?1600:0))/10})
  jointAt.forEach((p,i)=>{write(mean,i,p);write(bindOrigin,i,chart(p))})
  published.forEach((id,i)=>{write(mean,layout.joints+i,local(id));write(native,i,charted[i])})

  // Where the head block meets the torso its edits fade out.
  const inBlock=i=>i>=block.first&&i<block.first+H
  const border=new Set()
  for(let f=0;f<data.quads.length;f+=4){
    const quad=data.quads.subarray(f,f+4)
    if(quad.some(inBlock)&&!quad.every(inBlock))for(const i of quad)if(inBlock(i))border.add(i)
  }
  const edge=[...border].map(local)
  const seam=Float32Array.from({length:H},(_,i)=>{
    const p=local(published[i])
    return Math.min(...edge.map(q=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])))
  }),mask=seam.map(d=>smooth(4,38,d))
  const mirror=Uint32Array.from({length:H},(_,i)=>{
    const j=data.mirror[published[i]]
    return inBlock(j)?j-block.first:i
  })

  const group=name=>new Set(groupVertices(data,name))
  const lining=group('mouth_sock'),sockets=group('eye_sockets'),upperLip=group('upper_lip'),lowerLip=group('lower_lip')
  const shares=Array.from({length:H},(_,i)=>{
    const id=published[i]
    return regionShares(charted[i],lining.has(id)?'mouth':sockets.has(id)?'eye':null)
  })
  const other=name=>name.endsWith('_L')?name.slice(0,-1)+'R':name.endsWith('_R')?name.slice(0,-1)+'L':name
  const shape=createComponents(data)
  const place=id=>id-block.first
  const markers={}
  for(const [id,vertex] of Object.entries(handles)){
    markers['gizmo_'+id]=place(vertex)
    if(other(id)!==id)markers['gizmo_'+other(id)]=mirror[place(vertex)]
  }
  const points=[...Object.entries(sculpted),...Object.values(between).map((v,i)=>['between_'+String(i).padStart(2,'0'),v])],seen=new Set()
  for(const [name,id] of points){
    const v=place(id)
    if(seen.has(v)||mask[v]<.9)continue
    seen.add(v).add(mirror[v])
    markers['landmark_'+name]=v
    if(mirror[v]!==v)markers['landmark_'+name+'_r']=mirror[v]
  }
  const patches=regionNames.map(id=>{
    const ids=[],weights=[]
    const add=(i,w)=>{if(w>.0015){ids.push(layout.joints+i);weights.push(w)}}
    if(id==='eye_L'||id==='eye_R'){ids.push(id==='eye_L'?joints.eyeLeft:joints.eyeRight);weights.push(1)}
    if(id==='mouth'){ids.push(joints.upper,joints.lower);weights.push(1,1)}
    // Both halves of a face divide alike, whatever the asymmetry of the template.
    for(let i=0;i<H;i++)add(i,((shares[i].get(id)??0)+(shares[mirror[i]].get(other(id))??0))/2)
    if(id==='mouth')for(let i=H;i<left;i++)add(i,1)
    if(id==='eye_L'||id==='eye_R'){
      const from=id==='eye_L'?left:layout.right
      for(let i=from;i<from+layout.eye;i++)add(i,1)
    }
    return {id,mirror:other(id),ids:Uint32Array.from(ids),weights:Float32Array.from(weights)}
  })
  // Leave no gap where a share was too small to keep.
  const total=new Float32Array(size)
  for(const p of patches)p.ids.forEach((i,k)=>{total[i]+=p.weights[k]})
  for(const p of patches){
    p.weights=p.weights.map((w,k)=>w/total[p.ids[k]])
    const origin=new Float32Array(3)
    for(const i of p.ids)for(let c=0;c<3;c++)origin[c]+=mean[3*i+c]/p.ids.length
    p.origin=origin
  }
  const byName=Object.fromEntries(patches.map(p=>[p.id,p]))
  for(const p of patches){
    const sign=p.id.endsWith('_R')?-1:1,source=byName[sign<0?other(p.id):p.id]
    p.handles=Object.entries(markers).filter(([name])=>name.startsWith('landmark_')).map(([,v])=>v)
      .filter(v=>(shares[v].get(p.id)??0)>.3||(shares[mirror[v]].get(other(p.id))??0)>.3)
    p.modes=modeCount(other(p.id)===p.id)+3*p.handles.length
    p.quant=new Float32Array(p.modes).fill(1)
    let basis
    Object.defineProperty(p,'pca',{get:()=>basis??=sign>0?shape.modes(p,mean,mirror):reflected(source,p,mirror)})
    const motion=shape.motion(source,mean)
    p.limits={min:motion.move.map(v=>-v),max:motion.move,minRotation:motion.turn.map(v=>-v),maxRotation:motion.turn,
      minScale:1-motion.scale,maxScale:1+motion.scale}
  }

  const jointOf=new Uint8Array(count),upperTeeth=new Set(upper)
  for(let i=H;i<count;i++)
    jointOf[i]=i<left?upperTeeth.has(published[i])?joints.upper:joints.lower:i<layout.right?joints.eyeLeft:joints.eyeRight
  const db={
    patches,strength,markers,mean,native,bindOrigin,mask,mirror,jointOf,parents:[-1,0,0,joints.hinge,0,joints.eyeLeft,joints.eyeRight],raw:channels,
    sites:Object.fromEntries(Object.entries(sites).map(([name,id])=>[name,place(id)])),
    frameVertices:[place(handles.ear_L),mirror[place(handles.ear_L)],place(sites.forehead),place(sites.noseBase)]
  }
  const usable=Array.from(mask,(w,i)=>w>.6&&!lining.has(published[i])&&!sockets.has(published[i]))
  // Millimetres to the torso, for the skin that shows.
  db.seam=seam.map((d,i)=>lining.has(published[i])||sockets.has(published[i])?0:d)
  // The skin a scan shows: the face, the sides of the head and the throat, but not the
  // back, which hair or a cap covers on most scans.
  db.shown=usable.flatMap((open,i)=>open&&i%5===0&&native[3*i+2]>1&&native[3*i+1]>149?[i]:[])
  // Where a face may leave the published shapes: see ../likeness/places.js.
  let spread
  db.places=()=>spread??=spreadPlaces({count:pointCount,
    chart:Float32Array.from(native.subarray(0,3*H),v=>.01*v),template:Float32Array.from(mean.subarray(3*layout.joints,3*size),v=>.01*v),
    usable,
    lip:Array.from(mask,(_,i)=>upperLip.has(published[i])?1:lowerLip.has(published[i])?-1:0)})
  // How a person differs from the template, in centimetres: weights of the published
  // components, eyes as eye-form.js tells them, and millimetres at the places above.
  db.person=({shape:weights,eyes,points})=>{
    const moved=shape.displacement(weights,size)
    for(const [id,...d] of data.eyes(eyes))for(let c=0;c<3;c++)moved[3*(layout.joints+id-block.first)+c]+=.1*d[c]
    if(points?.some(Boolean))db.places().forEach(({ids,weights},n)=>{
      const [x,y,z]=points.subarray(3*n,3*n+3)
      if(x||y||z)ids.forEach((i,k)=>{
        const v=3*(layout.joints+i),w=.1*weights[k]
        moved[v]+=w*x;moved[v+1]+=w*y;moved[v+2]+=w*z
      })
    })
    return moved
  }
  // The same as a whole face for the face library.
  db.face=person=>{
    const moved=db.person(person)
    return patches.map(p=>shape.describe(p,mean,moved))
  }
  return db
}
