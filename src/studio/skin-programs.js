// Live figures and digit cards opt out. UV baking keeps both paths.
// Edits to an enabled detail change the attributes, not the program.
export function setSkinDetails(material,feet,hands){
  const {defines}=material
  if(defines.SKIP_FOOT_DETAIL===!feet&&defines.SKIP_HAND_DETAIL===!hands)return
  defines.SKIP_FOOT_DETAIL=!feet
  defines.SKIP_HAND_DETAIL=!hands
  material.needsUpdate=true
}

const parallel='KHR_parallel_shader_compile'
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))

// Three r181 normally enables the extension on the first material (often
// the contact shadow). On Chrome/ANGLE, linking before enabling completion
// queries lets the browser cache the finished program across restarts.
export function linkBeforeQueries(renderer,draw){
  const {extensions}=renderer,{has}=extensions
  extensions.has=name=>name===parallel||has.call(extensions,name)
  try{return draw()}finally{extensions.has=has}
}

async function poll(ready){
  const deadline=performance.now()+180000
  do{await pause(16)}while(performance.now()<deadline&&!ready())
}

// Destroying an in-flight context can stall the entire GPU process.
// Let its link finish even if the user has moved on to another edit.
export async function warmSkin(prepare){
  try{
    const task=prepare()
    try{await poll(task.ready)}finally{task.dispose()}
  }catch(error){console.warn('Skin cache warmup unavailable.',error)}
}

// Keep the last frame while a new skin program links. Three's compileAsync
// keeps polling the material even if an edit replaces it or closes the stage.
export function skinPrograms(renderer,submit,render,prime,onProgress){
  const gl=renderer.getContext()
  if(!gl.getSupportedExtensions()?.includes(parallel))return
  // Three non-empty detail combinations per pass. A promise is a warmup,
  // true means the live renderer has already submitted this combination.
  const variants=new Map()
  let version,environment,pass,pending,first=true
  const linked=program=>program.isReady()
  function current(job){
    if(pending!==job)return false
    if(!gl.isContextLost())return true
    cancel()
    return false
  }
  async function wait(job){
    const {variant}=job
    onProgress?.(job.details,1,variant?2:1)
    if(variant){
      // Coalesce rapid toggles before allocating a context. Only the
      // current edit may submit a program to the live renderer.
      await pause(100)
      if(!current(job))return
      if(!variants.has(variant))variants.set(variant,warmSkin(prime))
      await Promise.race([variants.get(variant),new Promise(stop=>job.stop=stop)])
      if(!current(job))return
      variants.set(variant,true)
      onProgress?.(job.details,2,2)
    }
    try{
      const programs=job.programs??submit(false)
      await poll(()=>!current(job)||programs.every(linked))
    }catch(error){console.warn('Skin precompile unavailable.',error)}
    if(!current(job))return
    stop()
    render()
  }
  function stop(){
    if(!pending)return
    pending.stop?.()
    pending=null
    onProgress?.()
  }
  function cancel(){
    stop()
    version=environment=pass=undefined
    variants.clear()
  }
  function defer(material,lighting,output){
    // Reflections can finish preparing while the original program links.
    if(version===material?.version&&environment===lighting&&pass===output)return !!pending
    version=material?.version
    environment=lighting
    pass=output
    stop()
    if(!material)return
    try{
      const {SKIP_HAND_DETAIL,SKIP_FOOT_DETAIL}=material.defines
      const details=(SKIP_HAND_DETAIL===false?1:0)+(SKIP_FOOT_DETAIL===false?2:0)
      // Output encoding, shadows and IBL can change without a new material.
      const variant=details&&`${details}/${pass}/${!!lighting}`
      if(!first&&prime&&variant&&variants.get(variant)!==true&&gl.getExtension(parallel)){
        pending={variant,details}
      }else{
        const programs=submit(first)
        first=false
        if(variant)variants.set(variant,true)
        if(!gl.getExtension(parallel)||programs.every(linked))return false
        pending={programs,details}
      }
      pending.done=wait(pending)
      return true
    }catch(error){console.warn('Skin precompile unavailable.',error)}
  }
  return {initial:draw=>linkBeforeQueries(renderer,draw),defer,cancel,get ready(){return pending?.done}}
}
