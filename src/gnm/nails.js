// The nail tools fit plates to a bed measured in each last phalanx frame.
// Toenail vertices are authored with the foot. GNM's fingers have their own
// proportions, so their beds are the reference beds scaled to each finger.
import {Quaternion,Vector3} from 'three'
import {beds,createNailMask} from '../extremities/nails.js'
import {smooth} from '../math/mesh.js'

// Fingertip length and half width the reference beds were measured on, mm.
const reference={thumb_03:[31,9.5],index_03:[26,7.8],middle_03:[26,7.8],ring_03:[24,7.4],pinky_03:[25,6.6]}

export function nailFit(body,mesh,asset){
  const {anchor,jointNames,jointBase,jointRotation,offsets,jointIds}=body
  const v=new Vector3()
  function frame(name){
    const joint=jointNames.indexOf(name)
    const origin=new Vector3().fromArray(jointBase,3*joint).multiplyScalar(.01)
    const inverse=new Quaternion().fromArray(jointRotation,4*joint).conjugate()
    return {joint,local:i=>v.fromArray(anchor,3*i).sub(origin).applyQuaternion(inverse).multiplyScalar(1000)}
  }
  const nailBeds={}
  for(const name of Object.keys(reference)){
    const {joint,local}=frame(name+'_l')
    let tip=0,lo=0,hi=0
    for(let i=0;i<anchor.length/3;i++){
      if(jointIds[offsets[i]]!==joint)continue
      const p=local(i)
      tip=Math.max(tip,p.x);lo=Math.min(lo,p.z);hi=Math.max(hi,p.z)
    }
    const [start,end,center,radius,z0,z1]=beds[name],[length,half]=reference[name]
    const along=tip/length,across=(hi-lo)/2/half
    nailBeds[name]=[start*along,end*along,center*across,radius*across,z0*across,z1*across]
  }
  const toeNails=new Map(),toeEdges=[]
  for(const [toe,stored] of Object.entries(asset.nails)){
    for(const [side,sign] of [['_l',1],['_r',-1]]){
      const ids=stored.map(j=>mesh.newStart[sign>0?0:1]+j)
      toeNails.set(toe+side,ids)
      const {joint,local}=frame(toe+'_02'+side)
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
      for(const i of ids){
        const p=local(i)
        for(const [k,x] of [p.x,p.z,p.y].entries()){min[k]=Math.min(min[k],x);max[k]=Math.max(max[k],x)}
      }
      toeEdges.push({joint,local,up:sign,min,max})
      if(sign>0)nailBeds[toe+'_02']=[min[0],max[0],(min[1]+max[1])/2,(max[1]-min[1])/2,0,0]
    }
  }
  // Fingers follow the scaled beds. Toes use the authored vertices.
  const nailMask=createNailMask({...body,nailBeds})
  for(let i=0;i<nailMask.length;i++)if(jointNames[jointIds[offsets[i]]].includes('toe_'))nailMask[i]=0
  // A plate edge falls between vertices, so its colour fades across them.
  const nailTone=nailMask.slice()
  for(const {joint,local,up,min,max} of toeEdges)for(let i=0;i<nailTone.length;i++){
    if(jointIds[offsets[i]]!==joint)continue
    const p=local(i)
    if(up*p.y<Math.min(up*min[2],up*max[2])-.8)continue
    const [along,across]=[p.x,p.z].map((x,k)=>(2*x-min[k]-max[k])/(max[k]-min[k]))
    nailTone[i]=smooth(1.2,.88,(along**4+across**4)**.25)
  }
  for(const ids of toeNails.values())for(const i of ids)nailMask[i]=1
  return {nailMask,nailBeds,nailTone}
}
