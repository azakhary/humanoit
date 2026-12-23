import {Matrix4} from 'three'
import {createGarmentSurface} from '../clothing/garment-layers.js'
import {garmentSlot,surfaceFamily} from '../clothing/definitions.js'

// Flexible, paired shoes are authored directly in the grounded wearer's
// frame (mm). Only a layer confined to the foot/ankle zone and extending
// below the bare foot can be a sole. Check the whole rest layer, not the
// current pose, a single trim mesh, or a user-supplied name.
const soleCache=new WeakMap()
function hasSole({parts}){
  let below=false
  for(const {positions} of parts){
    for(let i=1;i<positions.length;i+=3){
      const y=positions[i]
      if(y>250||y< -150)return false
      if(y<0)below=true
    }
  }
  return below
}
function flexibleSole(item){
  if(item?.type!=='projectGarment')return false
  const {geometry}=item
  if(!geometry)return item.sole===true
  if(!soleCache.has(geometry))soleCache.set(geometry,hasSole(geometry))
  return soleCache.get(geometry)
}

export function garmentInfo(item){
  const {id,type,name}=item
  return {id,type,name,...(flexibleSole(item)&&{sole:true})}
}

function matches(item,slot){
  return garmentSlot(item?.type)===slot||slot==='feet'&&flexibleSole(item)
}

// A live layer is a child of the figure. In decoded playback a single
// group contains all the meshes, identified by their original garment ID.
export function garmentMeshes(group,preview,slot,type){
  const includes=item=>item?.type&&(slot===undefined||matches(item,slot))&&(!type||item.type===type)
  const meshes=[]
  for(const layer of group.children){
    if(!layer.visible)continue
    if(layer===preview?.group){
      for(const mesh of layer.children){
        if(!mesh.visible)continue
        const item=preview.items.find(i=>i.id===mesh.userData.previewGarmentId)
        if(item?.visible!==false&&mesh.isMesh&&includes(item))meshes.push(mesh)
      }
    }else if(includes(layer.userData.ultrahumanGarment)){
      for(const mesh of layer.children)if(mesh.visible&&mesh.isMesh)meshes.push(mesh)
    }
  }
  return meshes
}

// Compose only below the figure, so scene placement never changes contact.
export function garmentPanels(layer,meshes,ownerId,options={}){
  if(layer.matrixAutoUpdate)layer.updateMatrix()
  const matrix=new Matrix4()
  return meshes.map(mesh=>{
    if(mesh.matrixAutoUpdate)mesh.updateMatrix()
    return createGarmentSurface(mesh,{...options,ownerId,matrix:matrix.multiplyMatrices(layer.matrix,mesh.matrix)})
  })
}

export function wardrobeSurfaces(group,preview){
  const order=new Map(preview?.items.map((item,i)=>[item.id,i]))
  const depth=mesh=>order.get(mesh.userData.previewGarmentId)??mesh.parent.userData.garmentDepth??0
  return garmentMeshes(group,preview).sort((a,b)=>depth(b)-depth(a)).flatMap(mesh=>{
    const item=mesh.parent===preview?.group
      ?preview.items.find(i=>i.id===mesh.userData.previewGarmentId)
      :mesh.parent.userData.ultrahumanGarment
    if(surfaceFamily(item)==='jewelry')return []
    return garmentPanels(mesh.parent,[mesh],item.id??mesh.parent.uuid,{borrowed:mesh.parent===preview?.group})
  })
}
