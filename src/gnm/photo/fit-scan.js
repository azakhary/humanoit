import {readFile} from '../../app/ui.js'
import {personTask} from './person-task.js'

// Fits the face to a scanned head: first through pictures of it, then to its surface.
export async function fitScan(ctx){
  const original=ctx.s,file=await readFile('.glb,.obj')
  if(!file||original!==ctx.s)return
  if(file.size>256e6)return ctx.notify('Choose a scan smaller than 256 MB.',true)
  let scan
  const fit=await personTask(ctx,'Reading the scan','face',async progress=>{
    const {photographScan}=await import('./scan-photos.js')
    scan=await photographScan(file,progress)
    return scan.pictures.map(image=>({image,lamplit:true}))
  },async(fit,progress)=>(await import('./settle-scan.js')).settleOn(ctx,scan,fit,progress))
  if(!fit)return
  ctx.edit(s=>{s.head=fit.state.head},'commit',{panel:true})
  ctx.notify('Face fitted to the scan · typical gap '+(1000*fit.gap).toFixed(1)+' mm · Undo to restore')
}
