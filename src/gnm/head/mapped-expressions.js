import {expressionNames} from '../../character/expressions.js'

// The 51 shapes that games and face trackers know, from Apple's public description of each.
// Left and Right are those of the person, and so are In and Out, towards the nose and away.
const pairs={
  eyeBlink:'eyeBlink',eyeLookDown:'eyeLookDown',eyeLookUp:'eyeLookUp',eyeSquint:'eyeSquintInner',eyeWide:'eyeWiden',
  mouthSmile:'mouthCornerPull',mouthFrown:'mouthCornerDepress',mouthDimple:'mouthDimple',mouthStretch:'mouthStretch',
  mouthPress:'mouthLipsPress',mouthLowerDown:'mouthLowerLipDepress',mouthUpperUp:'mouthUpperLipRaise',
  browDown:'browDown',browOuterUp:'browRaiseOuter',cheekSquint:'eyeCheekRaise',noseSneer:'noseWrinkle'
}
const both=(...names)=>names.flatMap(name=>[name+'L',name+'R'])
const shapes={
  ...Object.fromEntries(Object.entries(pairs).flatMap(([shape,name])=>[['Left','L'],['Right','R']].map(([side,tag])=>[shape+side,[name+tag]]))),
  eyeLookInLeft:['eyeLookRightL'],eyeLookOutLeft:['eyeLookLeftL'],eyeLookInRight:['eyeLookLeftR'],eyeLookOutRight:['eyeLookRightR'],
  jawOpen:['jawOpen'],jawForward:['jawFwd'],jawLeft:['jawLeft'],jawRight:['jawRight'],mouthLeft:['mouthLeft'],mouthRight:['mouthRight'],
  mouthFunnel:both('mouthFunnelU','mouthFunnelD'),mouthPucker:both('mouthLipsPurseU','mouthLipsPurseD'),
  mouthRollUpper:both('mouthLipsRollInU'),mouthRollLower:both('mouthLipsRollInD'),mouthShrugUpper:['jawChinRaiseU'],mouthShrugLower:['jawChinRaiseD'],
  browInnerUp:both('browRaiseIn'),cheekPuff:both('mouthCheekBlow'),tongueOut:['tongueOut']
}
export const mappedExpressions=expressionNames.map(name=>({name,channels:Object.fromEntries(shapes[name].map(channel=>[channel,1]))}))
