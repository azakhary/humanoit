import {garmentPanels} from '../studio/garment-meshes.js'
import {createLayerRegistry} from './garment-layers.js'
import {surfaceFamily} from './definitions.js'
import {createCouture} from './couture.js'
import {createTailored} from './tailored.js'
import {createFitted} from './fitted.js'
import {createJewelry} from './jewelry.js'
import {createLoose} from './loose.js'
export {underLayer} from './definitions.js'

// Live editing and the Dynamic worker use the same layer constructors.
export function createLayer(body,item,frame,layer,identity,refresh,prepared){
  switch(surfaceFamily(item)){
    case 'jewelry':return createJewelry(body,identity)
    case 'couture':return createCouture(body,item,identity,refresh)
    case 'loose':return createLoose(body,item,frame,{refresh,layer,identity})
    case 'tailored':return createTailored(body,item,{refresh,identity,prepared})
    case 'fitted':return createFitted(body,item,{refresh})
    default:throw Error('Unknown garment surface.')
  }
}

// Keep the native cloth stack for fitted shells and NeDO. The display
// surfaces also include garments without a simulation mesh.
export function garmentStack(){
  const layers=[],registry=createLayerRegistry()
  function register(instance,item){
    if(instance.cloth)layers.push(instance.cloth)
    const group=instance.group
    if(!group.visible||surfaceFamily(item)==='jewelry')return
    const meshes=group.children.filter(m=>m.visible&&m.isMesh&&m.geometry.attributes.position)
    registry.register(garmentPanels(group,meshes,item.id,{solid:true}))
  }
  return {layers,registry,register}
}
