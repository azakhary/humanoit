// The baked motions run in workers, which receive the numbers of a body and none of its
// functions. The worker that joins the sections needs only its surface, and the ones that pose
// it open the whole body from its package.
import {gnmBytes} from './pack.js'
import {createWearer} from './wearer.js'
import {wearSkin} from './portrait.js'
import {loadGnmBytes} from './index.js'

export async function receive(input){
  const {body}=input
  input.packed=await gnmBytes()
  // Not enumerable, so that the body can still be posted to the next worker.
  for(const [name,value] of Object.entries(createWearer(body)))Object.defineProperty(body,name,{value})
  Object.defineProperty(body.portrait,'wear',{value:wearSkin(body.portrait)})
}
export function enact(input){
  input.body=loadGnmBytes(input.packed)
  input.db={raw:input.body.head.rawControls}
}
