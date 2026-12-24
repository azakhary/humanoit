// Which part of the body a click on the skin means, and the controls that shape it.
import {headRegion} from '../app/control-regions.js'

const parts=[
  [/^neck|^head|^eye/,'neck_01'],[/^clavicle/,'shoulders'],[/^upperarm/,'bicep'],[/^lowerarm/,'forearm'],
  [/^hand|_metacarpal_/,'hand'],[/^thigh/,'thigh'],[/^calf/,'calf'],[/^foot|^ball/,'foot'],
  [/^spine_0[45]/,'chest'],[/^spine/,'waist'],[/./,'pelvis']
]
const digit=/^(thumb|index|middle|ring|pinky|bigtoe|indextoe|middletoe|ringtoe|littletoe)_0[123]_/

// limbs names the joint of the limb that each joint belongs to.
export function regionPicker({head,coarseOf,offsets,jointIds,limbs}){
  return i=>{
    const k=coarseOf(i)-head.offset
    // The mesh of the head runs down the neck.
    if(k>=0&&k<head.vertexCount&&head.chart[3*k+1]>1.485)return headRegion({anchor:head.chart,head},k)
    const joint=limbs[jointIds[offsets[i]]]
    return digit.exec(joint)?.[1]??parts.find(([pattern])=>pattern.test(joint))[1]
  }
}
export const regionControls={
  neck_01:['neck'],shoulders:['shoulders','chest'],bicep:['upperArm','armLength'],forearm:['armLength'],hand:['handLength'],
  thigh:['thigh','legLength'],calf:['calf','legLength'],foot:['footLength'],chest:['chest','torso'],waist:['waist','torso'],pelvis:['hips','waist']
}
// The control of a girth or a length, by the number of the MetaHuman control. A tool that knows nothing
// better than number 4 would read the waist that clothes sit on.
const measures={1:'chest',4:'waist',7:'hips',10:'neck',11:'thigh',13:'calf',15:'armLength',17:'upperArm',20:'torso'}
export const controlFor=key=>measures[key]
