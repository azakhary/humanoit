// Convert Google's published gnm_body.npz and gnm_openxr_head.npz (Apache 2.0) to
// the browser format.
// Shape bases are stored as 16-bit steps with one scale per component. The
// occlusion and tissue thickness of the body with its own feet are traced here
// too, because both take seconds.
import {unzipSync} from 'fflate'
import asset from '../src/gnm/foot-asset.json' with {type:'json'}
import {packArchive} from '../src/gnm/format.js'
import {buildMesh} from '../src/gnm/mesh.js'
import {normals} from '../src/math/mesh.js'
import {probes} from './character-maps/bake.mjs'
import {gnmSource} from './gnm-source.mjs'
import {bodyOfHead} from './gnm-expressions.mjs'

// Three bytes per vertex: open sky, open cavity, and thickness up to 32 mm.
async function traceShade(data){
  const {template,triangles}=buildMesh(data,asset)
  const shared=(Type,values)=>{
    const out=new Type(new SharedArrayBuffer(4*values.length))
    out.set(values)
    return out
  }
  const p=shared(Float32Array,template),faces=shared(Uint32Array,triangles)
  const n=shared(Float32Array,normals(template,triangles))
  const sky=await probes(p,n,faces,false),tissue=await probes(p,n,faces,true)
  const shade=new Uint8Array(template.length)
  for(let i=0;i<shade.length/3;i++)shade.set([sky[2*i],sky[2*i+1],tissue[2*i+1]],3*i)
  return shade
}

export function parseNpy(bytes){
  if(bytes[0]!==0x93||String.fromCharCode(...bytes.subarray(1,6))!=='NUMPY')throw Error('Not a NumPy array.')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const wide=bytes[6]>1
  const size=wide?view.getUint32(8,true):view.getUint16(8,true)
  const start=(wide?12:10)+size
  const header=new TextDecoder().decode(bytes.subarray(wide?12:10,start))
  const descr=/'descr':\s*'([^']+)'/.exec(header)?.[1]
  const shape=/'shape':\s*\(([^)]*)\)/.exec(header)?.[1].split(',').map(v=>v.trim()).filter(Boolean).map(Number)
  if(!descr||!shape||/'fortran_order':\s*True/.test(header))throw Error('Unsupported NumPy layout.')
  const count=shape.reduce((a,b)=>a*b,1)
  const body=bytes.slice(start)
  const unicode=/^<U(\d+)$/.exec(descr)
  if(unicode){
    const width=Number(unicode[1]),codes=new Uint32Array(body.buffer,0,count*width)
    const data=Array.from({length:count},(_,i)=>String.fromCodePoint(...codes.subarray(i*width,(i+1)*width).filter(Boolean)))
    return {shape,data}
  }
  const kind={'<f4':Float32Array,'<f8':Float64Array,'<i4':Int32Array,'<i8':BigInt64Array,'|u1':Uint8Array,'|b1':Uint8Array}[descr]
  if(!kind)throw Error('Unsupported NumPy type '+descr)
  if(body.byteLength<count*kind.BYTES_PER_ELEMENT)throw Error('Truncated NumPy array.')
  let data=new kind(body.buffer,0,count)
  if(kind===BigInt64Array)data=Int32Array.from(data,Number)
  return {shape,data}
}

function quantize(data,rows){
  const size=data.length/rows
  const steps=new Int16Array(data.length),scales=new Float32Array(rows)
  for(let r=0;r<rows;r++){
    let peak=0
    for(let i=r*size;i<(r+1)*size;i++)peak=Math.max(peak,Math.abs(data[i]))
    const scale=scales[r]=peak/32767||1
    for(let i=r*size;i<(r+1)*size;i++)steps[i]=Math.round(data[i]/scale)
  }
  return {steps,scales}
}

// read(name) of the arrays in an npz file, each of them once.
export function reader(npz,title){
  const files=unzipSync(npz)
  return name=>{
    const file=files[name+'.npy']
    if(!file)throw Error('The '+title+' has no '+name+'.')
    delete files[name+'.npy']
    return parseNpy(file)
  }
}

// The named expressions on the block of body vertices that the head can move.
function readActions(npz,body){
  const read=reader(npz,'GNM expression head')
  const names=read('expression_names').data,basis=read('expression_basis').data
  const map=bodyOfHead(read,body)
  // The published fields carry some hundredths of a millimetre of noise far from
  // the face. The block is where any of them really moves.
  const size=3*map.length,moved=new Set()
  for(let i=0;i<basis.length;i++)if(Math.abs(basis[i])>5e-5)moved.add(map[Math.floor(i%size/3)])
  const first=Math.min(...moved),count=Math.max(...moved)-first+1
  const out=new Float32Array(names.length*count*3)
  for(let e=0;e<names.length;e++)for(let i=0;i<map.length;i++){
    if(map[i]<first||map[i]>=first+count)continue
    for(let c=0;c<3;c++)out[3*(e*count+map[i]-first)+c]=basis[e*size+3*i+c]
  }
  return {names,first,...quantize(out,names.length)}
}

export async function convertGnm(npz,headNpz){
  const read=reader(npz,'GNM body')
  const template=read('template_vertex_positions')
  const vertexCount=template.shape[0]
  const identity=read('vertex_identity_basis'),expression=read('expression_basis')
  const identityQ=quantize(identity.data,identity.shape[0])
  const expressionQ=quantize(expression.data,expression.shape[0])
  const deformWeights=read('deformation_rig/skinning_weights')
  const joints=deformWeights.shape[0]
  const offsets=new Uint32Array(vertexCount+1),ids=[],weights=[]
  for(let v=0;v<vertexCount;v++){
    for(let j=0;j<joints;j++){
      const w=deformWeights.data[j*vertexCount+v]
      if(w>1e-5){ids.push(j);weights.push(w)}
    }
    offsets[v+1]=ids.length
  }
  const groupNames=read('vertex_group_names').data,groups=read('vertex_groups').data
  const groupOffsets=new Uint32Array(groupNames.length+1),groupIds=[],groupWeights=[]
  for(let g=0;g<groupNames.length;g++){
    for(let v=0;v<vertexCount;v++){
      const w=groups[g*vertexCount+v]
      if(w>.001){groupIds.push(v);groupWeights.push(Math.round(Math.min(1,w)*255))}
    }
    groupOffsets[g+1]=groupIds.length
  }
  const meta={
    model:'GNM body 4.0',license:'Apache-2.0',publisher:'Google',source:gnmSource.page,
    jointNames:read('joint_names').data,identityNames:read('identity_names').data,
    expressionNames:read('expression_names').data,groupNames,
    deformNames:read('deformation_rig/joint_names').data
  }
  const quads=Uint32Array.from(read('quads').data),templateJoints=Float32Array.from(read('template_joint_positions').data)
  const actions=readActions(headNpz,{...meta,template:template.data,quads,templateJoints,groupOffsets,groupIds})
  Object.assign(meta,{actionNames:actions.names,actionStart:actions.first})
  const floats=name=>Float32Array.from(read(name).data)
  const uints=name=>Uint32Array.from(read(name).data)
  const arrays={
    template:Float32Array.from(template.data),
    identity:identityQ.steps,identityScales:identityQ.scales,
    expression:expressionQ.steps,expressionScales:expressionQ.scales,
    action:actions.steps,actionScales:actions.scales,templateJoints,
    identityJoints:floats('joint_identity_basis'),
    parents:floats('joint_parent_indices'),
    boneFrames:floats('bone_aligned_template_joint_orientations'),
    skeletalMapping:floats('skeletal_pca_mapping'),
    triangles:uints('triangles'),quads,
    quadUvs:floats('quad_uvs'),mirror:uints('mirror_indices'),
    controlJoints:floats('deformation_rig/control_joint_indices'),
    twistDrivers:floats('deformation_rig/twist_driver_indices'),
    twistFractions:floats('deformation_rig/twist_fractions'),
    skinOffsets:offsets,skinJoints:Uint8Array.from(ids),skinWeights:Float32Array.from(weights),
    groupOffsets,groupIds:Uint32Array.from(groupIds),groupWeights:Uint8Array.from(groupWeights)
  }
  return packArchive(meta,{...arrays,shade:await traceShade({...meta,...arrays})})
}
