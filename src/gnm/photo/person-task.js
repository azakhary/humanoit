// Runs a fit from pictures that stay out of the project, with progress and Escape, and
// returns it if nothing else changed the face meanwhile. photos(progress) reads them
// as fit-person.js takes them, and after(fit, progress) may go on from there.
export async function personTask(ctx,label,scope,photos,after=fit=>fit){
  if(ctx.loading||ctx.pending)return
  const original=ctx.s
  const fit=await ctx.task(label+'…',async()=>{
    let cancelled=false,last=0
    const cancel=e=>{if(e.key==='Escape'){e.stopImmediatePropagation();cancelled=true}}
    const progress=async text=>{
      if(performance.now()-last>75){
        ctx.dom.busy.textContent=text+' · Esc to cancel'
        await new Promise(resolve=>setTimeout(resolve,0))
        last=performance.now()
      }
      if(cancelled||ctx.s!==original)throw new DOMException('Cancelled','AbortError')
    }
    window.addEventListener('keydown',cancel,true)
    try{
      const {fitPerson}=await import('./fit-person.js')
      const list=(await photos(progress)).map((photo,i)=>({key:'photo'+i,angle:'Front',flip:false,...photo}))
      const fit=await fitPerson(ctx,ctx.snapshot(),list,scope,list[0],progress)
      return fit.error?fit:await after(fit,progress)
    }catch(e){
      if(e.name==='AbortError')return {error:'Cancelled.'}
      throw e
    }finally{
      window.removeEventListener('keydown',cancel,true)
      ctx.draw()
    }
  })
  if(!fit||original!==ctx.s)return
  if(!fit.error)return fit
  ctx.notify(fit.error,true)
}
