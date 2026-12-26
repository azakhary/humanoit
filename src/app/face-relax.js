import {Matrix3,Vector3} from 'three'
import {HEAD} from '../head/archive.js'
import {relaxStroke} from '../head/relax.js'
import {smoothingPins} from '../head/smoothing.js'
import {isRigged} from '../rig/modes.js'
import {headMesh,headSkin} from '../head/places.js'
import {hasFigure} from './bodies.js'

// Both the viewport and MCP pick on the visible pose. Work on the generated
// rest surface in the body's scale, subtracting any live facial expression.
export function createFaceRelax({s,body,model},options){
  const h=s.head,live=model?.head
  if(!hasFigure(s.engine)||!body?.head||!h||!live?.anchor||!model.restPositions||!model.rest?.headProjection)
    throw Error('Choose a character with an editable face.')
  if(isRigged(s))throw Error('Remove the animation rig before smoothing the face.')
  const {head}=body,{anchor,triangles}=headMesh(body)
  const projection=new Matrix3().setFromMatrix4({elements:model.rest.headProjection})
  const active=live.inspectTeeth||live.raw?.some(Boolean)||typeof h.expression==='string'||
    Object.values(h.expression??{}).some(Boolean)||Object.values(h.rawExpression??{}).some(Boolean)
  const neutral=active?head.apply({positions:body.anchor},{...h,expression:{},rawExpression:{}}).head.anchor:live.anchor
  const positions=new Float64Array(Math.min(3*HEAD,neutral.length))
  const v=new Vector3(),a=new Vector3(),rest=headSkin(body,model.restPositions)
  for(let i=0;i<positions.length;i+=3){
    v.fromArray(neutral,i).sub(a.fromArray(live.anchor,i)).applyMatrix3(projection)
      .add(a.fromArray(rest,i)).multiplyScalar(1000).toArray(positions,i)
  }
  return relaxStroke({positions,anchor,triangles,head,projection,
    pins:smoothingPins(head,h),initial:h.localSmoothing},options)
}

export function applyFaceRelax(s,{offsets}){
  if(Object.keys(offsets).length)s.head.localSmoothing=offsets
  else delete s.head.localSmoothing
}
