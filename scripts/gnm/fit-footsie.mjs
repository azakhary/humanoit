// Re-attach the Footsie 2 anatomy points, toe base shape, surface
// displacement and complexion to the GNM foot. The source attachments index
// the MetaHuman body, so this conversion reads it once. The output is private
// Footsie 2 material for the local package folder and is used without it.
//
//   node scripts/gnm/fit-footsie.mjs <pack root> [gnm.bin]
// The pack root is the folder that holds Addons/.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {BufferAttribute,BufferGeometry,Quaternion,Triangle,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {readEpic} from '../../src/epic/archive.js'
import {footTopology} from '../../src/extremities/foot-residual.js'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {footsieBytes,footsieJSON} from '../../src/platform/footsie.js'
import {readMountedFile} from '../../services/package-store.mjs'

const [output,gnmFile]=process.argv.slice(2)
if(!output){
  console.error('Usage: node scripts/gnm/fit-footsie.mjs <pack root> [gnm.bin]')
  process.exit(2)
}
const height=.247
// The authored toes already swell and narrow. The full source displacement on
// top of them pinches each toe at its root, the little toe most of all.
const toeShare=[.6,.6,.6,.45,.2]
const source=await readEpic({bytes:await readMountedFile('Runtime/epic/form-v1.bin')})
const target=loadGnmBytes(gnmFile?await readFile(gnmFile):await readMountedFile('Addons/body/gnm.bin'))
const binding=await footsieJSON('binding.json')
const residual=await footsieBytes('residual.bin')
const complexion=new Uint8Array(await footsieBytes('complexion.bin'))

// Segments that carry a foot: head joint, and the joint or tip it points to.
const toes=['bigtoe','indextoe','middletoe','ringtoe','littletoe']
function landmarks(body,tag){
  const at=name=>new Vector3().fromArray(body.jointBase,3*body.jointNames.indexOf(name+tag)).multiplyScalar(.01)
  const tip=name=>{
    const joint=body.jointNames.indexOf(name+tag),head=at(name)
    const axis=head.clone().sub(at(name.replace('_02','_01'))).normalize()
    const p=new Vector3()
    let far=0
    for(let i=0;i<body.anchor.length/3;i++)if(body.jointIds[body.offsets[i]]===joint)
      far=Math.max(far,p.fromArray(body.anchor,3*i).sub(head).dot(axis))
    return head.addScaledVector(axis,far)
  }
  const segments={calf:[at('calf'),at('foot')],foot:[at('foot'),at('ball')],ball:[at('ball'),at('middletoe_01')]}
  for(const toe of toes){
    segments[toe+'_01']=[at(toe+'_01'),at(toe+'_02')]
    segments[toe+'_02']=[at(toe+'_02'),tip(toe+'_02')]
  }
  return segments
}
const bone=name=>name.replace(/_[lr]$/,'').replace('toe_03','toe_02')
function group(body,i){
  const name=bone(body.jointNames[body.jointIds[body.offsets[i]]])
  return toes.findIndex(toe=>name.startsWith(toe+'_'))
}
function toeShares(i){
  let share=1
  for(let k=target.offsets[i];k<target.offsets[i+1];k++){
    const digit=toes.findIndex(toe=>target.jointNames[target.jointIds[k]].startsWith(toe+'_'))
    if(digit>=0)share-=(1-toeShare[digit])*target.weights[k]
  }
  return share
}
// Neighbouring vertices of a web can land on opposite walls of the source,
// and the share changes from toe to forefoot within a few millimetres.
function even(records){
  const {offsets,neighbors}=target.topology
  let field=new Map(records)
  for(let pass=0;pass<12;pass++){
    const next=new Map()
    for(const [i,d] of field){
      const mean=d.map(()=>0),count=offsets[i+1]-offsets[i]
      for(let q=offsets[i];q<offsets[i+1];q++)field.get(neighbors[q])?.forEach((v,c)=>{mean[c]+=v/count})
      next.set(i,d.map((v,c)=>.5*(v+mean[c])))
    }
    field=next
  }
  records.length=0
  records.push(...field)
}
function warp(side){
  const tag=side?'_r':'_l'
  const from=landmarks(source,tag),to=landmarks(target,tag)
  const size=to.foot[0].distanceTo(to.foot[1])/from.foot[0].distanceTo(from.foot[1])
  const bones=Object.fromEntries(Object.keys(from).map(name=>{
    const a=from[name][1].clone().sub(from[name][0]),b=to[name][1].clone().sub(to[name][0])
    const along=name==='calf'?1:b.length()/a.length()
    a.normalize();b.normalize()
    return [name,{head:from[name][0],next:to[name][0],axis:a,along,turn:new Quaternion().setFromUnitVectors(a,b)}]
  }))
  const out=new Float32Array(source.anchor.length)
  const p=new Vector3(),q=new Vector3(),sum=new Vector3()
  const sign=side?-1:1
  for(let i=0;i<out.length/3;i++){
    if(!(sign*source.anchor[3*i]>0&&source.anchor[3*i+1]<height+.1))continue
    sum.set(0,0,0)
    let total=0
    for(let k=source.offsets[i];k<source.offsets[i+1];k++){
      const name=bone(source.jointNames[source.jointIds[k]])
      const b=bones[name]??bones[name.startsWith('calf')?'calf':'foot']
      p.fromArray(source.anchor,3*i).sub(b.head)
      const t=p.dot(b.axis)
      q.copy(b.axis).multiplyScalar(t)
      p.sub(q).multiplyScalar(size).addScaledVector(b.axis,t*b.along).applyQuaternion(b.turn).add(b.next)
      sum.addScaledVector(p,source.weights[k])
      total+=source.weights[k]
    }
    sum.divideScalar(total).toArray(out,3*i)
  }
  return out
}

// Closest points on one side of a surface, never across to another toe.
function surface(positions,triangles,keep,groupOf){
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(positions,3))
  const sets=new Map()
  for(const digit of [-1,0,1,2,3,4]){
    const faces=[]
    for(let t=0;t<triangles.length;t+=3){
      const ids=[triangles[t],triangles[t+1],triangles[t+2]]
      if(!ids.every(keep))continue
      // The shared forefoot borders every toe.
      if(!ids.every(i=>groupOf(i)===digit||groupOf(i)<0))continue
      faces.push(t)
    }
    const one=new BufferGeometry()
    one.setAttribute('position',geometry.attributes.position)
    one.setIndex(faces.flatMap(t=>[triangles[t],triangles[t+1],triangles[t+2]]))
    const index=one.index.array.slice()
    sets.set(digit,{tree:new MeshBVH(one,{indirect:true}),index,faces})
  }
  const hit={point:new Vector3()},shape=new Triangle(),mix=new Vector3()
  return function closest(point,digit){
    const {tree,index,faces}=sets.get(digit)
    const near=tree.closestPointToPoint(point,hit)
    const ids=[0,1,2].map(k=>index[3*near.faceIndex+k])
    shape.setFromAttributeAndIndices(geometry.attributes.position,...ids)
    shape.getBarycoord(hit.point,mix)
    return {ids,triangle:faces[near.faceIndex],weights:mix.toArray(),distance:near.distance}
  }
}

// Nail plates are rigid and sit on a smooth bed. The source displacement
// carries the source nail folds, which do not line up with this mesh, so each
// bed and its rim take one affine motion fitted over the bed.
function settleNails(records,side){
  const moved=new Map(records),tag=side?'_r':'_l',rim=.004
  const at=i=>Array.from(target.anchor.subarray(3*i,3*i+3))
  for(const toe of toes){
    const joint=target.jointNames.indexOf(toe+'_02'+tag)
    const toeVertices=[...Array(target.anchor.length/3).keys()].filter(i=>target.jointIds[target.offsets[i]]===joint)
    const bed=toeVertices.filter(i=>target.nailMask[i]>.5)
    const mean=[0,0,0]
    for(const i of bed)at(i).forEach((v,k)=>{mean[k]+=v/bed.length})
    const row=i=>[1,...at(i).map((v,k)=>(v-mean[k])*100)]
    // Damped normal equations. A nearly flat bed cannot tilt out of plane.
    const a=Array.from({length:4},(_,k)=>[0,0,0,0].map((v,j)=>j===k&&k?.05:0).concat(0,0,0))
    for(const i of bed){
      const r=row(i),d=moved.get(i)??[0,0,0]
      for(let k=0;k<4;k++){
        for(let j=0;j<4;j++)a[k][j]+=r[k]*r[j]
        for(let c=0;c<3;c++)a[k][4+c]+=r[k]*d[c]
      }
    }
    for(let k=0;k<4;k++){
      const scale=a[k][k]
      for(let j=0;j<7;j++)a[k][j]/=scale
      for(let other=0;other<4;other++)if(other!==k){
        const factor=a[other][k]
        for(let j=0;j<7;j++)a[other][j]-=factor*a[k][j]
      }
    }
    for(const i of toeVertices){
      const p=at(i)
      const gap=Math.min(...bed.map(j=>Math.hypot(...at(j).map((v,k)=>v-p[k]))))
      if(gap>=rim)continue
      const keep=gap/rim,r=row(i),d=moved.get(i)??[0,0,0]
      moved.set(i,[0,1,2].map(c=>keep*d[c]+(1-keep)*r.reduce((sum,v,k)=>sum+v*a[k][4+c],0)))
    }
  }
  records.length=0
  records.push(...[...moved].sort((x,y)=>x[0]-y[0]).filter(([,d])=>d.some(Boolean)))
}

const header=new Uint32Array(residual,0,4),view=new DataView(residual)
const deltas=[header[2],header[3]].map((count,side)=>{
  const map=new Map()
  const start=16+(side?16*header[2]:0)
  for(let i=0;i<count;i++){
    const k=start+16*i
    map.set(view.getUint32(k,true),[0,1,2].map(j=>view.getFloat32(k+4+4*j,true)))
  }
  return map
})

const fitted={topology:footTopology(target),sha256:binding.sha256}
const records=[[],[]]
const tint=new Uint8Array(4*target.anchor.length/3).fill(128)
const vertex=new Vector3(),error=[]
for(const [side,name] of ['left','right'].entries()){
  const sign=side?-1:1
  const warped=warp(side)
  const inside=body=>i=>sign*body.anchor[3*i]>0&&body.anchor[3*i+1]<height+.08
  const onSource=surface(warped,source.triangles,inside(source),i=>group(source,i))
  const onTarget=surface(target.anchor,target.triangles,inside(target),i=>group(target,i))
  const fit=binding[name]
  const base=new Map()
  for(const record of fit.toeBase.records)base.set(record.k/3,record)
  const toeBase=[]
  for(let i=0;i<target.anchor.length/3;i++){
    if(!(sign*target.anchor[3*i]>0&&target.anchor[3*i+1]<height))continue
    const digit=group(target,i),near=onSource(vertex.fromArray(target.anchor,3*i),digit)
    const share=toeShares(i)
    error.push(near.distance)
    const delta=[0,0,0]
    near.ids.forEach((id,k)=>deltas[side].get(id)?.forEach((d,c)=>{delta[c]+=share*near.weights[k]*d}))
    if(delta.some(Boolean))records[side].push([i,delta])
    const toe=[0,0,0,0]
    near.ids.forEach((id,k)=>{
      const from=base.get(id)
      if(from)['width','x','y','z'].forEach((key,c)=>{toe[c]+=share*near.weights[k]*(from[key]??0)})
    })
    if(toe.some(Boolean))toeBase.push([i,toe])
    // Complexion, sampled where footSkinGLSL reads it. The feet lie in the second tile.
    const corners=[0,1,2].map(k=>source.indices[near.triangle+k])
    let u=0,v=0
    corners.forEach((id,k)=>{u+=near.weights[k]*source.uv[2*id];v+=near.weights[k]*source.uv[2*id+1]})
    u-=1
    if(v<1/3){u=.5+3*(u-.5);v*=2.5}else v=.75+.75*(v-1/3)
    if(u>=0&&u<1&&v>=0&&v<1){
      const at=4*(Math.floor(v*1024)*1024+Math.floor(u*1024))
      tint.set(complexion.subarray(at,at+4),4*i)
    }
  }
  const nearest=id=>{
    const near=onTarget(vertex.fromArray(warped,3*id),group(source,id))
    return near.ids[near.weights.indexOf(Math.max(...near.weights))]
  }
  const cover={}
  const centre=new Vector3(),point=new Vector3()
  for(const [part,list] of Object.entries(fit.cover)){
    const out=cover[part]=[]
    for(let i=0;i<list.length;i+=2){
      const ids=[0,1,2].map(k=>source.triangles[list[i+1]-list[i+1]%3+k])
      centre.set(0,0,0)
      for(const id of ids)centre.add(point.fromArray(warped,3*id))
      const near=onTarget(centre.divideScalar(3),group(source,ids[0]))
      out.push(list[i],3*near.triangle)
    }
  }
  even(records[side]);even(toeBase)
  settleNails(records[side],side)
  fitted[name]={map:fit.map.map(nearest),cover,toeBase:{span:fit.toeBase.span,records:toeBase.map(([i,[width,x,y,z]])=>({k:3*i,width,x,y,z}))},arm:fit.arm}
}

const bytes=Buffer.alloc(16*(1+records[0].length+records[1].length))
bytes.writeUInt32LE(0x31524648,0)
bytes.writeUInt32LE(fitted.topology,4)
bytes.writeUInt32LE(records[0].length,8)
bytes.writeUInt32LE(records[1].length,12)
let k=16
for(const side of records)for(const [id,delta] of side){
  bytes.writeUInt32LE(id,k)
  delta.forEach((d,j)=>bytes.writeFloatLE(d,k+4+4*j))
  k+=16
}

const folder=join(output,'Addons','footsie2-gnm')
await mkdir(folder,{recursive:true})
await writeFile(join(folder,'gnm-binding.json'),JSON.stringify(fitted))
await writeFile(join(folder,'gnm-residual.bin'),bytes)
await writeFile(join(folder,'gnm-complexion.bin'),tint)
error.sort((a,b)=>a-b)
const mm=q=>(1000*error[Math.floor(q*(error.length-1))]).toFixed(1)
console.log('Matched '+error.length+' foot vertices. Distance to the warped source: median '+mm(.5)+' mm, 95% '+mm(.95)+' mm.')
