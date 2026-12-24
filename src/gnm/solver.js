// Poses a resting body: Google's skinning with the corrections of this body on top. Each solver
// writes to buffers of its own, so that a playback leaves the pose on screen alone.
import {Euler,Quaternion,Vector3} from 'three'
import {poseIds} from '../posing/poses.js'
import {translatePose} from '../posing/translate.js'
import {topology} from '../math/mesh.js'
import {footCorrectives} from './foot.js'
import {createHinges} from './hinges.js'
import {yieldFingers} from './hands.js'
import {forwardKinematics,skinPalette,skinVertices} from './model.js'
import {settlePose} from './refine.js'

// angles sets the channels of a named pose and lock holds the feet of a stance. quads are the
// triangles of the published vertices.
export function solverOf({rig:{mesh,skeleton,offsets,jointIds,weights},asset,neutral,quads,angles,lock}){
  const {joints}=skeleton,count=joints.length,skin={offsets,jointIds,weights}
  const jointNames=joints.map(j=>j.name),parents=joints.map(j=>j.parent)
  const correct=footCorrectives(asset,mesh,jointNames)
  // Joints are corrected on the published vertices. The ones between follow.
  const coarse=mesh.count-mesh.refined.count
  const hinge=createHinges({jointNames,parents,offsets:offsets.subarray(0,coarse+1),jointIds,weights,topology:topology(coarse,quads)})
  const footSpan=(joints,tag)=>{
    const [a,b]=['foot','ball'].map(name=>3*skeleton.index.get(name+tag))
    return Math.hypot(joints[a]-joints[b],joints[a+1]-joints[b+1],joints[a+2]-joints[b+2])
  }
  const neutralSpan=['_l','_r'].map(tag=>footSpan(neutral.joints,tag))

  return function createSolver(){
    const make=f=>Array.from({length:count},f)
    const bind=make(()=>new Quaternion()),local=make(()=>new Quaternion())
    const world=make(()=>new Quaternion()),at=make(()=>new Vector3())
    const euler=new Euler(0,0,0,'ZYX'),moved=make(()=>new Vector3())
    const d=new Float64Array(9*count),palette=new Float64Array(12*count)
    const result={
      positions:new Float32Array(3*mesh.count),joints:new Float32Array(3*count),
      rotations:new Float32Array(4*count),poseEuler:new Float64Array(3*count),skin,skinMatrices:palette
    }
    const corrected=new Float32Array(3*mesh.count)

    // The steps that only find the feet can leave the hands unfinished.
    function solve(rest,finished=true){
      for(let i=0;i<count;i++){
        bind[i].fromArray(rest.rotations,4*i).normalize()
        euler.set(d[9*i+3],d[9*i+4],d[9*i+5])
        result.poseEuler.set([euler.x,euler.y,euler.z],3*i)
        // The bone's delta about its own axes, as a world-aligned rotation.
        local[i].setFromEuler(euler).premultiply(bind[i]).multiply(world[i].copy(bind[i]).conjugate())
      }
      forwardKinematics(joints,rest.joints,local,world,at)
      // Retargeted motion moves a joint in its parent's bone frame and
      // carries everything below it.
      for(let i=0;i<count;i++){
        const p=parents[i]
        moved[i].set(d[9*i],d[9*i+1],d[9*i+2])
        if(p>=0){
          moved[i].applyQuaternion(bind[p]).applyQuaternion(world[p])
          moved[i].add(moved[p])
        }
      }
      for(let i=0;i<count;i++)at[i].add(moved[i])
      skinPalette(rest.joints,world,at,palette)
      const scales=['_l','_r'].map((tag,h)=>footSpan(rest.joints,tag)/neutralSpan[h])
      skinVertices(skin,palette,correct(d,rest.positions,corrected,scales)??rest.positions,result.positions)
      if(finished){
        hinge(rest.positions,rest.joints,world,result.positions)
        settlePose(mesh.refined,rest.positions,skin,palette,result.positions)
      }
      for(let i=0;i<count;i++){
        at[i].toArray(result.joints,3*i)
        world[i].clone().multiply(bind[i]).toArray(result.rotations,4*i)
      }
    }
    function ground(){
      let floor=Infinity
      for(let i=1;i<result.positions.length;i+=3)floor=Math.min(floor,result.positions[i])
      for(let i=1;i<result.positions.length;i+=3)result.positions[i]-=floor
      for(let i=0;i<count;i++){
        result.joints[3*i+1]-=floor
        palette[12*i+7]-=floor
      }
    }
    function pose(rest,poseId,options){
      if(!poseIds.includes(poseId))throw RangeError('Unknown body pose '+poseId)
      if(options.channels)d.set(options.channels)
      else{
        angles(d,poseId,options,rest)
        if(options.hold)yieldFingers(d,jointNames,options)
      }
      const supports=poseId==='stride'||poseId==='squat'||poseId==='contrapposto'
      const locked=supports&&options.lockFeet!==false&&!options.poseOffsets
      solve(rest,!locked)
      if(locked){
        // The lock levels the soles, so a turn that somebody asked of a leg or an ankle comes after it.
        const manual=[]
        for(const [name,value] of Object.entries(options.angles??{})){
          const i=skeleton.index.get(name)
          if(i===undefined||!/^(thigh|calf|foot)_[lr]$/.test(name))continue
          for(let j=0;j<3;j++)if(value[j])manual.push([9*i+3+j,value[j]*Math.PI/180])
        }
        for(const [k,r] of manual)d[k]-=r
        solve(rest,false)
        lock(rest,result,d)
        for(const [k,r] of manual)d[k]+=r
        solve(rest)
      }
      if(options.ground!==false)ground()
      if(options.translations&&Object.keys(options.translations).length)
        translatePose({parents,jointNames},result,options.translations)
      return result
    }
    return {pose,palette,bind,world}
  }
}
