// An editor skeleton over the GNM joints. Names and local axes follow the
// convention of Humanoit's hand and foot code: X runs down a limb (up a leg
// segment), Z is the flexion axis, and right-side frames are the negated mirror
// of the left. Axes are derived from GNM's own joint positions.
import {Matrix4,Quaternion,Vector3} from 'three'
import {fingers,toes} from '../extremities/controls.js'
import {smooth} from '../math/mesh.js'
import {footWeights} from './foot.js'
import {buildMesh} from './mesh.js'

const palmShare=.25

function createSkeleton(data){
  const joints=[],index=new Map()
  function add(name,parent,extra){
    index.set(name,joints.length)
    joints.push({name,parent:parent===null?-1:index.get(parent),control:-1,...extra})
  }
  const gnm=name=>{
    const i=data.jointNames.indexOf(name)
    if(i<0)throw Error('The GNM body has no joint '+name)
    return {control:i}
  }
  add('root',null)
  add('pelvis','root',gnm('hips'))
  add('spine_01','pelvis',gnm('spine_1'))
  add('spine_02','spine_01',gnm('spine_2'))
  add('spine_03','spine_02',{at:['spine_02','spine_04',.5]})
  add('spine_04','spine_03',gnm('spine_3'))
  add('spine_05','spine_04',{at:['spine_04','neck_01',.5]})
  add('neck_01','spine_05',gnm('neck'))
  add('neck_02','neck_01',{at:['neck_01','head',.5]})
  add('head','neck_02',gnm('head'))
  add('eye_l','head',gnm('left_eye'))
  add('eye_r','head',gnm('right_eye'))
  for(const [tag,side] of [['_l','left'],['_r','right']]){
    add('clavicle'+tag,'spine_05',gnm(side+'_shoulder'))
    add('upperarm'+tag,'clavicle'+tag,gnm(side+'_arm'))
    add('lowerarm'+tag,'upperarm'+tag,gnm(side+'_elbow'))
    add('hand'+tag,'lowerarm'+tag,gnm(side+'_hand'))
    for(const finger of fingers){
      let parent='hand'+tag
      if(finger!=='thumb'){
        add(finger+'_metacarpal'+tag,parent,{at:[parent,finger+'_01'+tag,palmShare]})
        parent=finger+'_metacarpal'+tag
      }
      for(let k=1;k<=3;k++){
        add(finger+'_0'+k+tag,parent,gnm(side+'_hand_'+finger+'_'+k))
        parent=finger+'_0'+k+tag
      }
    }
    add('thigh'+tag,'pelvis',gnm(side+'_leg'))
    add('calf'+tag,'thigh'+tag,gnm(side+'_knee'))
    add('foot'+tag,'calf'+tag,gnm(side+'_foot'))
    add('ball'+tag,'foot'+tag,gnm(side+'_toe_base'))
    for(const toe of toes){
      add(toe+'_01'+tag,'ball'+tag)
      add(toe+'_02'+tag,toe+'_01'+tag)
    }
  }
  // Publisher helper joints, after every joint their twist depends on.
  const controlIndex=new Map(joints.map((j,i)=>[j.control,i]))
  const deform=data.controlJoints.length,count=data.jointNames.length
  const deformIndex=new Int32Array(deform)
  for(let d=0;d<deform;d++){
    const control=controlIndex.get(data.controlJoints[d])
    const driver=data.twistDrivers[d]
    let twist
    if(driver>=0){
      const c=data.controlJoints[d]
      twist={
        follow:control,driver:controlIndex.get(driver),
        scale:data.twistFractions[d]-(driver===c?1:0),
        axis:new Vector3(data.boneFrames[9*c+2],data.boneFrames[9*c+5],data.boneFrames[9*c+8])
      }
    }
    if(d>=count){
      deformIndex[d]=joints.length
      add('gnm_'+data.deformNames[d],joints[control].name,{follow:control,driver:-1,...twist})
    }else if(twist){
      // A twisted control keeps posing its children untwisted.
      deformIndex[d]=joints.length
      add('gnm_twist_'+data.deformNames[d],joints[control].name,twist)
    }else deformIndex[d]=control
  }
  // The joint of the limb that each joint belongs to, by name. Google's helpers hang from it.
  const limbs=joints.map(joint=>{
    while(joint.name.startsWith('gnm_'))joint=joints[joint.parent]
    return joint.name
  })
  return {joints,index,deformIndex,limbs}
}

function frame(x,y){
  x=x.clone().normalize()
  const z=new Vector3().crossVectors(x,y).normalize()
  const across=new Vector3().crossVectors(z,x)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,across,z))
}

// World bind rotation of every editor joint for the given joint positions.
export function bindFrames(skeleton,positions){
  const {joints,index}=skeleton
  const out=joints.map(()=>new Quaternion())
  const v=(x,y,z)=>new Vector3(x,y,z)
  for(const [tag,mirror] of [['_l',1],['_r',-1]]){
    // Frames are built on the left, from a mirrored copy of the right.
    const at=name=>new Vector3().fromArray(positions,3*index.get(name)).multiply(v(mirror,1,1))
    const set=(name,q)=>{
      if(mirror>0)return out[index.get(name)].copy(q)
      const axis=i=>new Vector3().setComponent(i,1).applyQuaternion(q).multiply(v(1,-1,-1))
      out[index.get(name)].setFromRotationMatrix(new Matrix4().makeBasis(axis(0),axis(1),axis(2)))
    }
    const to=(a,b)=>at(b+tag).sub(at(a+tag))
    const back=v(0,0,-1),up=v(0,1,0)
    set('clavicle'+tag,frame(to('clavicle','upperarm'),back))
    set('upperarm'+tag,frame(to('upperarm','lowerarm'),back))
    const along=to('hand','middle_01').normalize()
    // Palm side of the plane through the wrist and the outer finger roots.
    const palm=to('hand','pinky_01').cross(to('hand','index_01')).normalize()
    if(palm.y>0)palm.negate()
    set('hand'+tag,frame(along,palm))
    const handY=palm.clone().addScaledVector(along,-palm.dot(along)).normalize()
    const forearm=to('lowerarm','hand').normalize()
    set('lowerarm'+tag,frame(forearm,new Vector3().crossVectors(handY.negate(),forearm)))
    for(const finger of fingers.slice(1)){
      set(finger+'_metacarpal'+tag,frame(to(finger+'_metacarpal',finger+'_01'),palm))
      set(finger+'_01'+tag,frame(to(finger+'_01',finger+'_02'),palm))
      set(finger+'_02'+tag,frame(to(finger+'_02',finger+'_03'),palm))
      set(finger+'_03'+tag,frame(to(finger+'_02',finger+'_03'),palm))
    }
    // All three thumb joints flex about one axis, set in the plane of the hand
    // so that opposition and grip carry the tip across the palm.
    const across=to('pinky_01','index_01').addScaledVector(along,-to('pinky_01','index_01').dot(along)).normalize()
    const flex=along.clone().multiplyScalar(.3).addScaledVector(across,.32)
      .addScaledVector(new Vector3().crossVectors(along,across),-.9)
    const toward=(a,b)=>new Vector3().crossVectors(flex,to(a,b))
    set('thumb_01'+tag,frame(to('thumb_01','thumb_02'),toward('thumb_01','thumb_02')))
    set('thumb_02'+tag,frame(to('thumb_02','thumb_03'),toward('thumb_02','thumb_03')))
    set('thumb_03'+tag,frame(to('thumb_02','thumb_03'),toward('thumb_02','thumb_03')))
    set('thigh'+tag,frame(to('calf','thigh'),back))
    set('calf'+tag,frame(to('foot','calf'),back))
    set('foot'+tag,frame(to('foot','calf'),back))
    const forward=to('foot','ball').multiply(v(1,0,1)).normalize()
    set('ball'+tag,frame(forward,up))
    for(const toe of toes){
      const ray=to(toe+'_01',toe+'_02').multiply(v(1,0,1)).normalize()
      set(toe+'_01'+tag,frame(ray,up))
      set(toe+'_02'+tag,frame(ray,up))
    }
  }
  // The trunk: X up the spine, Z towards the figure's right.
  const trunk=['pelvis','spine_01','spine_02','spine_03','spine_04','spine_05','neck_01','neck_02','head']
  for(const [i,name] of trunk.entries()){
    const a=new Vector3().fromArray(positions,3*index.get(name))
    const next=trunk[i+1]
    const x=next?new Vector3().fromArray(positions,3*index.get(next)).sub(a):v(0,1,0)
    out[index.get(name)].copy(frame(x,v(0,0,-1)))
  }
  return out
}

// Skin of the combined mesh over the editor skeleton.
export function bindSkin(data,asset){
  const mesh=buildMesh(data,asset)
  const skeleton=createSkeleton(data)
  const {index,deformIndex,joints}=skeleton
  const name=i=>joints[i].name
  const gnmRow=combined=>{
    const i=mesh.kept[combined]
    const row=[]
    for(let k=data.skinOffsets[i];k<data.skinOffsets[i+1];k++)
      row.push([name(deformIndex[data.skinJoints[k]]),data.skinWeights[k]])
    return row
  }
  const rows=mesh.kept.map((_,k)=>new Map())
  for(let k=0;k<mesh.kept.length;k++)for(const [bone,w] of gnmRow(k))rows[k].set(bone,(rows[k].get(bone)??0)+w)
  splitPalm(data,mesh,rows)
  rows.push(...footWeights(asset,mesh,gnmRow))
  for(const parents of mesh.refined.parents){
    const row=new Map()
    for(const v of parents)for(const [bone,w] of rows[v])row.set(bone,(row.get(bone)??0)+w/parents.length)
    rows.push(row)
  }
  const offsets=new Uint32Array(mesh.count+1),ids=[],weights=[]
  for(let v=0;v<mesh.count;v++){
    let sum=0
    for(const w of rows[v].values())if(w>1e-4)sum+=w
    // Strongest first: the nail and fold code reads the leading influence.
    for(const [bone,w] of [...rows[v]].sort((x,y)=>y[1]-x[1])){
      if(!(w>1e-4))continue
      const j=index.get(bone)
      if(j===undefined)throw Error('Unknown foot bone '+bone)
      ids.push(j);weights.push(w/sum)
    }
    offsets[v+1]=ids.length
  }
  return {mesh,skeleton,offsets,jointIds:Uint16Array.from(ids),weights:Float32Array.from(weights)}
}

// GNM has no palm joints. Share the palm part of each hand weight between the
// four metacarpals, fading in from the wrist and by distance to each ray.
function splitPalm(data,mesh,rows){
  for(const [tag,side] of [['_l','left'],['_r','right']]){
    const joint=key=>{
      const i=data.jointNames.indexOf(side+'_hand'+(key?'_'+key:''))
      return Array.from(data.templateJoints.subarray(3*i,3*i+3))
    }
    const wrist=joint('')
    const rays=fingers.slice(1).map(finger=>({finger,end:joint(finger+'_1')}))
    for(let k=0;k<rows.length;k++){
      const hand=rows[k].get('hand'+tag)
      if(!hand)continue
      const p=mesh.template.subarray(3*k,3*k+3)
      let total=0,fade=0
      const shares=rays.map(({end})=>{
        const d=end.map((e,c)=>e-wrist[c]),r=wrist.map((w,c)=>p[c]-w)
        const t=Math.max(0,Math.min(1,(r[0]*d[0]+r[1]*d[1]+r[2]*d[2])/(d[0]**2+d[1]**2+d[2]**2)))
        const dist=Math.hypot(...r.map((v,c)=>v-t*d[c]))
        const share=Math.exp(-((dist/.012)**2))
        total+=share
        fade=Math.max(fade,smooth(.15,.70,t))
        return share
      })
      if(total<1e-6||!fade)continue
      rows[k].set('hand'+tag,hand*(1-fade))
      for(const [n,{finger}] of rays.entries()){
        const key=finger+'_metacarpal'+tag
        rows[k].set(key,(rows[k].get(key)??0)+hand*fade*shares[n]/total)
      }
    }
  }
}
