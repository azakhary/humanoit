// Finger joints under a deep bend. Linear skinning pulls the knuckle in and
// drives the two sides of the fold through each other. The knuckle keeps its
// distance from the joint here, and the fold closes on the plane between the
// two bones.
import {Quaternion,Vector3} from 'three'
import {fingers} from '../extremities/controls.js'
import {smooth} from '../math/mesh.js'

// Reach of a fold along the bone and to its side, in metres.
const reach=.026,width=.0125
// Squeezed flesh spreads: how much wider a finger folded on itself is.
const spread=.16

export function createHinges({jointNames,parents,offsets,jointIds,weights,topology}){
  const count=offsets.length-1
  const hinges=[]
  for(const tag of ['_l','_r'])for(const finger of fingers)for(let k=1;k<=3;k++){
    if(finger==='thumb'&&k===1)continue
    const joint=jointNames.indexOf(finger+'_0'+k+tag)
    if(joint<0)continue
    const far=new Set(jointNames.flatMap((name,i)=>name.startsWith(finger+'_0')&&name.endsWith(tag)&&+name[finger.length+2]>=k?[i]:[]))
    const near=new Set(jointNames.flatMap((name,i)=>{
      const own=name.startsWith(finger+'_')&&name.endsWith(tag)&&!far.has(i)
      return own||k===1&&(name==='hand'+tag||name.endsWith('_metacarpal'+tag))?[i]:[]
    }))
    const ids=[],share=[],hold=[]
    for(let v=0;v<count;v++){
      let a=0,b=0
      for(let h=offsets[v];h<offsets[v+1];h++){
        if(far.has(jointIds[h]))a+=weights[h]
        else if(near.has(jointIds[h]))b+=weights[h]
      }
      // Webs and the wrist also answer to other joints.
      const own=smooth(.55,1,a+b)
      if(own){ids.push(v);share.push(a/(a+b));hold.push(own)}
    }
    const next=jointNames.indexOf(finger+'_0'+Math.min(k+1,3)+tag)
    const from=k===3?jointNames.indexOf(finger+'_02'+tag):joint
    hinges.push({joint,parent:parents[joint],from,next,ids:Uint32Array.from(ids),share:Float32Array.from(share),hold:Float32Array.from(hold),level:k,thumb:finger==='thumb'})
  }
  // Skin that a finger root pulls out of shape evens out: between two fingers,
  // where it is pulled both ways, and over the knuckle, which is round.
  const finger=jointNames.map(name=>fingers.indexOf(name.split('_')[0]))
  const webs=[],bends=new Float64Array(jointNames.length)
  for(let v=0;v<count;v++){
    const shares=new Map()
    for(let h=offsets[v];h<offsets[v+1];h++){
      const f=finger[jointIds[h]]
      if(f>=0)shares.set(f,(shares.get(f)??0)+weights[h])
    }
    const pull=smooth(.02,.2,[...shares.values()].sort((a,b)=>b-a)[1]??0)
    const tag=pull&&jointNames[jointIds[offsets[v]]].slice(-2)
    if(pull)webs.push({v,pull:.7*pull,roots:[...shares.keys()].map(f=>jointNames.indexOf(fingers[f]+'_01'+tag))})
  }
  const web=evening(webs.length)
  // The knuckles are found again in every pose, in place.
  const knuckle=evening(hinges.filter(h=>h.level===1).reduce((n,h)=>n+h.ids.length,0))
  // Moves listed vertices towards the middle of their neighbours.
  function evening(size){
    const vertex=new Uint32Array(size),pull=new Float32Array(size)
    let used=0
    return {
      clear(){used=0},
      add(v,amount){vertex[used]=v;pull[used++]=amount},
      run(out,passes){
        for(let pass=0;pass<passes;pass++)for(let i=0;i<used;i++){
          const at=3*vertex[i],start=topology.offsets[vertex[i]],end=topology.offsets[vertex[i]+1]
          let x=0,y=0,z=0
          for(let q=start;q<end;q++){
            const k=3*topology.neighbors[q]
            x+=out[k];y+=out[k+1];z+=out[k+2]
          }
          const share=1/(end-start),w=pull[i]
          out[at]+=w*(share*x-out[at]);out[at+1]+=w*(share*y-out[at+1]);out[at+2]+=w*(share*z-out[at+2])
        }
      }
    }
  }
  const relative=new Quaternion(),half=new Quaternion(),part=new Quaternion(),none=new Quaternion()
  const axis=new Vector3(),bone=new Vector3(),plane=new Vector3(),fold=new Vector3(),down=new Vector3()
  const v=new Vector3(),straight=new Vector3(),bent=new Vector3(),round=new Vector3()
  // rest: bind positions and joints; world: bind-to-posed rotation per joint.
  // Adds the correction to the skinned positions.
  return function correct(rest,joints,world,out){
    bends.fill(0)
    knuckle.clear()
    for(const {joint,parent,from,next,ids,share,hold,level,thumb} of hinges){
      relative.copy(world[parent]).conjugate().multiply(world[joint])
      if(relative.w<0)relative.set(-relative.x,-relative.y,-relative.z,-relative.w)
      const angle=2*Math.acos(Math.min(1,relative.w))
      bends[joint]=angle
      if(angle<.02)continue
      axis.set(relative.x,relative.y,relative.z).normalize()
      bone.fromArray(joints,3*next).sub(v.fromArray(joints,3*from)).normalize()
      half.slerpQuaternions(none,relative,.5)
      plane.copy(bone).applyQuaternion(half)
      fold.crossVectors(axis,bone)
      down.copy(fold).applyQuaternion(half)
      // The palm yields before a finger root folds against it.
      const turned=level===1?smooth(.45,1.35,angle):smooth(.1,.7,angle)
      const soft=(level===1?.004:.0016)*Math.sin(Math.min(angle,Math.PI/2)),across=level===1?.010:width
      const wider=level===2&&!thumb?spread*smooth(.7,1.6,angle):0
      for(let i=0;i<ids.length;i++){
        const k=3*ids[i],w=share[i]
        v.set(rest[k]-joints[3*joint],rest[k+1]-joints[3*joint+1],rest[k+2]-joints[3*joint+2])
        const along=v.dot(bone),side=v.dot(axis),depth=v.dot(fold)
        const near=hold[i]*smooth(reach,.4*reach,Math.abs(along))*smooth(1.8*across,.6*across,Math.abs(side))
        if(!near)continue
        bent.copy(v).applyQuaternion(relative)
        straight.copy(v).lerp(bent,w)
        v.addScaledVector(axis,wider*side)
        round.copy(v).applyQuaternion(part.slerpQuaternions(none,relative,w))
        const inside=smooth(-.002,.004,depth)
        if(level===1&&inside<1){
          const pull=.5*(1-inside)*hold[i]*Math.exp(-(along*along+side*side)/(.011*.011))
          if(pull>.01)knuckle.add(ids[i],pull*smooth(0,.8,angle))
        }
        if(inside){
          const front=w<.5?1:-1
          const over=front*round.dot(plane)
          const excess=.5*(over+Math.sqrt(over*over+soft*soft))*inside*turned
          round.addScaledVector(plane,-front*excess)
          // The pressed flesh goes sideways and out of the fold.
          round.addScaledVector(axis,.16*excess*Math.sign(side)*smooth(0,.006,Math.abs(side)))
          round.addScaledVector(down,.2*excess)
        }
        round.sub(straight).multiplyScalar(near).applyQuaternion(world[parent])
        out[k]+=round.x;out[k+1]+=round.y;out[k+2]+=round.z
      }
    }
    knuckle.run(out,3)
    web.clear()
    for(const {v,pull,roots} of webs){
      let bend=0
      for(const root of roots)bend=Math.max(bend,bends[root])
      if(bend)web.add(v,pull*smooth(0,.8,bend))
    }
    web.run(out,6)
    return out
  }
}
