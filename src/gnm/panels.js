// The controls that only this body has, at the places where src/app/body-contract.js lets it add some.
import {param} from '../app/body-panel.js'
import {faceAngles,addedPhotos} from '../app/reference-data.js'
import {button,div,groupBy,info,section} from '../app/ui.js'
import {fitScan} from './photo/fit-scan.js'
import {pickExpression} from './photo/pick-expression.js'

// A section whose rows are painted while it is open. Hundreds of closed rows would otherwise be
// painted at every step of a drag.
function restingSection(ctx,name,controls){
  const own=[],paint=()=>{for(const fn of own)fn()}
  const inner=Object.create(ctx,{watch:{value:fn=>{own.push(fn);fn()}}})
  const box=section(ctx,name,controls.map(c=>param(inner,ctx.fixed?{...c,diagnostic:true}:c)),false,null)
  box.addEventListener('toggle',()=>{if(box.open)paint()})
  ctx.watch(()=>{if(box.open)paint()})
  return box
}
// The components of the published model.
const components=page=>ctx=>Object.entries(groupBy(ctx.body.controls.filter(c=>c.area==='Face'&&c.page===page)))
  .map(([group,controls])=>restingSection(ctx,group,controls))

async function fitMouth(ctx){
  const board=ctx.dom.references
  await board.showFaces()
  if([...faceAngles,...addedPhotos].some(angle=>board.facePair(angle).item()))await board.runFit(undefined,'mouth')
  else ctx.notify('Add a face photo, then fit the lips again.')
}

export const panels={
  Shape:components('Shape'),Expression:components('Expression'),
  'From a photo':ctx=>[section(ctx,'From a photo',[
    button('Fit expression from photo',()=>pickExpression(ctx),'Image','secondary fill'),
    button('Fit brow motion from photo',()=>pickExpression(ctx,true),'Image','secondary fill'),
    info('Takes the expression of anyone. A face fitted to photos of the same person gives the closest match. The photo stays out of the project.')
  ],true)],
  '3D reference':ctx=>[section(ctx,'3D reference',[
    button('Fit from GLB or OBJ',()=>fitScan(ctx),'ScanFace','secondary fill'),
    info('Looks at the scan of a head from several sides and fits the face to it as to photos. Fine relief of the scan is not taken over.')
  ],true)],
  lips:ctx=>div('stack',button('Fit lips from photo',()=>fitMouth(ctx),'ScanFace','primary fill'),
    info('Takes the mouth of the person in the face photos and leaves the rest of the face.'))
}
