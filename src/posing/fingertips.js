// Virtual editing handles, not skeleton joints or animation channels.
// Fit their terminal length in the neutral skin and carry that length in
// the existing distal phalanx's posed frame, even while the skin deforms.
import {Euler,Quaternion,Vector3} from 'three'
import {digitSurface} from '../extremities/measure.js'
import {digitControls,fingers} from '../extremities/controls.js'

const pattern=/^(thumb|index|middle|ring|pinky)_tip_([lr])$/
const cache=new WeakMap()
const point=(p,i)=>new Vector3().fromArray(p,3*i)
const rotation=(p,i)=>new Quaternion().fromArray(p,4*i).normalize()
export const isFingertip=id=>pattern.test(id)
export const fingertipDriver=id=>isFingertip(id)?id.replace('_tip_','_03_'):null
export function fingertipLabel(id){
  const match=pattern.exec(id)
  if(match)return (match[2]==='l'?'Left ':'Right ')+(match[1]==='pinky'?'little':match[1])+' fingertip'
}

function fittedTips(body,m){
  if(body?.engine!=='epic'||!body.anchor||!body.offsets||!body.weights||!body.jointIds||!body.topology||
    !m?.restPositions||!m.restJoints||!m.restRotations)return []
  const prior=cache.get(body)
  if(prior?.positions===m.restPositions&&prior.joints===m.restJoints&&prior.rotations===m.restRotations)return prior.tips
  const tips=[]
  for(const side of ['l','r'])for(const digit of fingers){
    const name=digit+'_tip_'+side,driver=fingertipDriver(name),index=body.jointNames.indexOf(driver)
    if(index<0)continue
    const sign=side==='l'?1:-1
    const axis=new Vector3(sign,0,0).applyQuaternion(rotation(m.restRotations,index))
    const pivot=point(m.restJoints,index)
    const surface=digitSurface(body,'Hands',side==='l'?'left':'right',digit)
    let length=0
    for(const i of surface.vertices)length=Math.max(length,point(m.restPositions,i).sub(pivot).dot(axis))
    if(!Number.isFinite(length)||length<1e-6)continue
    tips.push({name,driver,index,local:new Vector3(sign*length,0,0)})
  }
  cache.set(body,{positions:m.restPositions,joints:m.restJoints,rotations:m.restRotations,tips})
  return tips
}

function posedTip(m,tip){
  return tip.local.clone().applyQuaternion(rotation(m.rotations,tip.index)).add(point(m.joints,tip.index))
}
export function fingertipPoint(body,m,id){
  if(!m?.joints||!m.rotations)return null
  const tip=fittedTips(body,m).find(t=>t.name===id)
  return tip?posedTip(m,tip):null
}
export function fingertipAnchors(body,m){
  if(!m?.joints||!m.rotations)return []
  return fittedTips(body,m).map(t=>({...t,point:posedTip(m,t)}))
}
export function posePoint(body,m,id){
  if(isFingertip(id))return fingertipPoint(body,m,id)
  const i=body.jointNames.indexOf(id)
  return i<0||!m?.joints?null:point(m.joints,i)
}

// Find the closest point on the distal flexion arc to the pointer. Work
// in the captured view plane (perspective ray when available) or in 3D
// for an axis drag. Only the authored local Z angle is changed.
export function fingertipDrag({body,model:m,s},id,normal,view){
  const tip=fittedTips(body,m).find(t=>t.name===id)
  if(!tip||!m.poseEuler||!m.rotations)return
  const {driver,index}=tip
  const pivot=point(m.joints,index),lever=posedTip(m,tip).sub(pivot)
  const rad=Math.PI/180
  const initial=new Euler(...m.poseEuler.slice(3*index,3*index+3),'ZYX')
  const axis=new Vector3(0,0,1).applyQuaternion(rotation(m.rotations,index)
    .multiply(new Quaternion().setFromEuler(initial).invert()))
  const base=[...(s.angles[driver]??[0,0,0])]
  // Use the same flexion limits as the native hand controls. A preset or
  // manually keyed pose already outside them may still be opened smoothly.
  const digit=id.split('_')[0],control=digitControls.find(c=>c.id===(digit==='thumb'?'thumbIp':digit+'Dip'))
  const low=Math.min(0,control.min*rad-initial.z),high=Math.max(0,control.max*rad-initial.z)
  const eye=normal&&view?.eye
  const eyeFromPivot=eye&&eye.clone().add(lever)
  return (angles,delta)=>{
    const target=lever.clone().add(delta)
    const error=a=>{
      const sample=lever.clone().applyAxisAngle(axis,a)
      if(eye){
        const ray=sample.clone().sub(eyeFromPivot)
        const depth=ray.dot(normal)
        if(Math.abs(depth)<1e-10)return Infinity
        sample.copy(eyeFromPivot).addScaledVector(ray,eye.clone().negate().dot(normal)/depth)
      }
      sample.sub(target)
      if(normal)sample.projectOnPlane(normal)
      // Choose the smallest bend when the projected arc overlaps itself.
      return sample.lengthSq()+lever.lengthSq()*1e-10*a*a
    }
    let best=0,cost=error(0),step=(high-low)/48
    if(step<=0)return
    const consider=a=>{const e=error(a);if(e<cost){cost=e;best=a}}
    for(let i=0;i<=48;i++)consider(low+i*step)
    for(let i=0;i<12;i++){
      step*=.5
      const a=best
      consider(Math.max(low,a-step));consider(Math.min(high,a+step))
    }
    if(Math.abs(best)<1e-7)return
    const next=[base[0],base[1],base[2]+best/rad]
    if(next.some(x=>Math.abs(x)>1e-6))angles[driver]=next
    else delete angles[driver]
  }
}
