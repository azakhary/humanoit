import {captureHands,validateHands} from '../extremities/hand-presets.js'
import {handTone} from '../extremities/hand-color.js'
import {sourceHandDetail} from '../extremities/hand-detail.js'

export const profileKey='humanoit.hand-studio.v1'
export const fields=['lightness','saturation','cool','roughness']
export const swatches=[
  ['Porcelain',69,-24,40],['Sand',33,-11,9],['Honey',12,12,-21],
  ['Natural',0,0,0],['Umber',-45,-7,-8],['Espresso',-93,-10,21]
]
export function newProfile(){
  return captureHands({digits:{},look:{handDetail:sourceHandDetail}})
}
export function readProfile(){
  try{
    const raw=localStorage.getItem(profileKey)
    if(raw)return validateHands(JSON.parse(raw))
  }catch(error){
    console.warn('Could not restore the hand preset.',error)
  }
  return newProfile()
}
export function parseProfile(text){
  if(text.length>65536)throw Error('Choose a hand preset under 64 KB.')
  return validateHands(JSON.parse(text))
}
export function updateProfile(profile,patch){
  for(const side of ['left','right']){
    const hand=profile[side]
    hand.detail??={...sourceHandDetail[side]}
    for(const key of fields)if(key in patch)hand.detail[key]=patch[key]
  }
}
// Darker tones are scaled by 2^(lightness*depth/100). A renderer whose base skin is lighter than
// the studio's reference hand needs more depth to reach the same swatch.
export function complexion(material,depth=1){
  const base=material.color.clone(),roughness=material.roughness
  return detail=>{
    handTone(material.color.copy(base),detail,0)
    material.color.multiplyScalar(2**(Math.min(0,detail?.lightness??0)*.01*(depth-1)))
    material.roughness=Math.max(.2,Math.min(1,roughness+(detail?.roughness??0)*.0025))
  }
}
