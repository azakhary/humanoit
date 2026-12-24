// The Footsie 2 study on the feet of this body. scripts/gnm/fit-footsie.mjs converts its
// surface, its colours and its anatomy to this foot mesh.
import {footTopology,installFootResidual} from '../extremities/foot-residual.js'
import {clamp} from '../math/mesh.js'
import {footsieBytes,footsieJSON} from '../platform/footsie.js'

const unfitted='Footsie 2 has not been fitted to the GNM body. Run scripts/gnm/fit-footsie.mjs.'

let colours
export async function loadFootStudy(){
  const [residual,complexion,binding]=await Promise.all([footsieBytes('gnm-residual.bin'),footsieBytes('gnm-complexion.bin'),footsieJSON('gnm-binding.json')])
    .catch(cause=>{throw Error(unfitted,{cause})})
  installFootResidual(residual,binding)
  colours=new Uint8Array(complexion)
}

export async function footBinding(body){
  const fitted=await footsieJSON('gnm-binding.json').catch(()=>null)
  if(fitted?.topology!==footTopology(body))throw Error(unfitted)
  return fitted
}

// The pigment of the study as a multiplier per vertex, fading out above the ankles. Every drawn
// frame asks for it, so an unchanged setting gives the same array again.
export function createFootTint(anchor){
  const n=anchor.length/3,weight=[.50,.60,.64]
  let shown=[],tint
  return detail=>{
    const amounts=['left','right'].map(side=>clamp(detail?.[side]?.studySkin??0,0,100)*.01)
    const next=colours?.length===4*n&&amounts.some(Boolean)?[colours,...amounts]:[]
    if(next.length===shown.length&&next.every((v,k)=>v===shown[k]))return tint
    shown=next;tint=undefined
    if(!next.length)return
    tint=new Float32Array(3*n).fill(1)
    for(let i=0;i<n;i++){
      const fit=amounts[anchor[3*i]>0?0:1]*clamp((.2-anchor[3*i+1])/.067,0,1)
      for(let c=0;c<3;c++)tint[3*i+c]=Math.exp(fit*weight[c]*(colours[4*i+c]-128)/255)
    }
    return tint
  }
}
