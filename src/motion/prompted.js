// Clips made from a typed prompt. A provider on this computer returns an
// ordinary skeletal GLB, so the clip is imported like any other file.
import {readMotion} from './external.js'

const route='/motion-prompt/'
async function call(path,options){
  const response=await fetch(route+path,options)
  if(response.ok)return response
  const message=await response.json().then(x=>x.error,()=>null)
  throw Object.assign(Error(typeof message==='string'?message:'The motion provider answered with an error ('+response.status+').'),{status:response.status})
}

// Only the local editor has the route. A hosted editor answers with a 404 or
// a page. Every other problem can be fixed and tried again.
export async function promptStatus(){
  try{
    const response=await call('status')
    if(!/json/.test(response.headers.get('content-type')))return {state:'none'}
    const {ready,error}=await response.json()
    return {state:ready?'ready':error?'failed':'loading',error}
  }catch({status,message}){
    return {state:{404:'none',503:'off',504:'loading'}[status]||'failed',error:status&&message}
  }
}

export async function makeMotion(prompt,seconds){
  const response=await call('motions',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({prompt,seconds})})
  const bytes=await response.arrayBuffer().catch(()=>{throw Error('The motion provider stopped before it finished.')})
  if(new TextDecoder().decode(bytes.slice(0,4))!=='glTF')throw Error('The motion provider did not return a GLB.')
  return readMotion(bytes,'Prompt.glb')
}
