import {readFile} from '../../app/ui.js'
import {personTask} from './person-task.js'

const isBrow=name=>name.startsWith('brow')

// Takes the expression, or only the movement of the brows, from a photo that stays out
// of the project.
export async function pickExpression(ctx,browsOnly=false){
  const original=ctx.s,file=await readFile('image/png,image/jpeg,image/webp')
  if(!file||original!==ctx.s)return
  if(file.size>32e6)return ctx.notify('Choose a photo smaller than 32 MB.',true)
  const image=new Image()
  image.src=URL.createObjectURL(file)
  const fit=await personTask(ctx,'Reading the photo','expression',()=>[{image}])
  URL.revokeObjectURL(image.src)
  if(!fit)return
  const {expression,rawExpression}=fit.state.head
  ctx.edit(s=>{
    const {head}=s
    if(!browsOnly)return Object.assign(head,{expression,rawExpression})
    const kept=Object.entries(head.rawExpression).filter(([name])=>!isBrow(name))
    head.rawExpression=Object.fromEntries([...kept,...ctx.body.head.rawControls.filter(isBrow).map(name=>[name,rawExpression[name]??0])])
  },'commit',{panel:true})
  ctx.notify((browsOnly?'Brow motion':'Expression')+' fitted to the photo · Undo to restore')
}
