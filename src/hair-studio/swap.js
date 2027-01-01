import {sameValue} from '../app/snapshots.js'
import {hasClothing} from '../clothing/visibility.js'

const keys=['hair','groom','hairColor','showHair']
const finished=look=>look.hair==='studio'&&!!look.groom&&!look.groom.pending

// The figure on screen must match the project in everything except its hair.
// Imported strands and a pressed body belong to other tools, so leave them to setup.
// Setup also cancels a loading clip, a bake and clothes that wait to be worn.
export function canSwapHair(ctx,next){
  const {stage,s,motion,clothing}=ctx,drawn=stage?.look,model=stage?.model
  return s.engine==='epic'&&!!stage?.figure.studio&&!!model&&!model.preview&&!model.loadPreview&&!model.externalPressure&&!s.attachments.groomHair&&
    !ctx.pending&&!ctx.comparing&&!ctx.hairPreview&&!ctx.drawnDentalPose&&
    !motion.active&&!motion.dynamic&&!motion.loading&&!motion.baking&&!clothing.baking&&!clothing.wearPending&&
    !ctx.footLift.active&&finished(s.look)&&finished(next.look)&&!drawn.bodyEditing&&
    (drawn.clothing!==false)===(next.look.clothing!==false&&hasClothing(next))&&
    Object.keys({...s.look,...next.look}).every(k=>keys.includes(k)||k==='clothing'||sameValue(drawn[k],next.look[k]))
}

// Replace the hairstyle on the displayed figure. The body and outfit do not
// depend on it. Returns false when the whole character has to be set up again.
export async function swapHair(ctx,next,read){
  if(!canSwapHair(ctx,next))return false
  const {stage,s}=ctx,{studio}=stage.figure,item=next.attachments.groom
  const changed=studio.assetId!==item?.id,data=changed&&item?await read(item.id):null
  // Another project opened meanwhile. Falling back would replace it with this one.
  if(ctx.s!==s||ctx.stage!==stage)return true
  const prev=ctx.checkpoint()
  try{
    if(changed)studio.attach(item?.id,data)
    // Keep the wardrobe and identity objects. Their fitted records still apply.
    ctx.s={...s,look:next.look,attachments:next.attachments}
    stage.restyle(Object.fromEntries(keys.map(k=>[k,next.look[k]])))
  }catch(e){
    await ctx.setup(structuredClone(prev.s),{origin:prev.origin,fit:false,restore:true})
    throw e
  }
  ctx.remember(prev)
  if(ctx.saveId)ctx.rememberSelection()
  ctx.panel()
  ctx.repaint()
  return true
}
