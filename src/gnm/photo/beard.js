// The beard and the mustache of a photo, without the review that Fit facial hair opens.
import {crop} from '../../app/auto-align/fit-facial-hair.js'
import {browFrame} from '../../app/auto-align/brow-trace.js'
import {hairEvidence} from '../../app/auto-align/brow-field.js'
import {lowerEvidence,lowerLoss,searchLowerHair,selectedHair} from '../../app/auto-align/lower-hair-fit.js'
import {createPortraitSampler,evaluatePortrait} from '../../app/auto-align/portrait-sampler.js'
import {projection} from '../../app/appearance/projection.js'
import {readAtlas} from '../../app/appearance/transfer.js'
import {lipBounds} from '../../portrait/pigment.js'

async function lowerHair(ctx,state,pair,data,step){
  const frame=browFrame(data)
  if(!(frame.span>=145))return {state,info:{changed:0}}
  await step('Checking alignment and facial hair contrast…')
  const {uv}=projection(ctx,pair,data,evaluatePortrait(ctx,state),{referencePixels:true})
  const rect=crop(frame,data.photo),measure=hairEvidence(readAtlas(uv,data.photo)),sampler=await createPortraitSampler(ctx,state,data)
  try{
    const layers={},render=state=>sampler.render(state,{rect,hideHair:true})
    for(const region of ['beard','mustache']){
      const target=lowerEvidence(measure,region,x=>lipBounds(ctx.body.head.mesh.anchor,x,ctx.body.portrait.lips)),loss=target&&lowerLoss(target,uv,rect)
      const fit=loss&&await searchLowerHair(state,target,loss,render,step)
      if(fit)layers[region]=fit
    }
    const regions=Object.keys(layers)
    return {state:regions.length?selectedHair(state,layers,new Set(regions)):state,info:{changed:regions.length}}
  }finally{sampler.dispose()}
}

// Where single hairs of a beard show, they say more than its shade. A beard that came with the
// skin takes the colour of the brows.
export async function fitLowerHair(ctx,state,original,pair,data,step){
  const info={}
  if(state.look.faceFidelity===true){
    const fit=await lowerHair(ctx,state,pair,data,step)
    info.beard=fit.info
    if(fit.info.changed)state=fit.state
  }
  if(!info.beard?.changed&&state.look.beardDensity&&!original.look.beardDensity)
    state={...state,look:{...state.look,beardColor:state.look.browColor}}
  return {state,info}
}
