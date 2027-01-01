import {directLibrary} from '../platform/library-cache.js'
import {attr,button,div,h,icon,info,pressed,span,title,titleRow,toggle,tool} from './ui.js'
import {sharePreset} from './community-share.js'
import {stepText} from './loading-steps.js'
import './digit-library.css'
import {projectStore} from './project-catalog.js'

// One listener reaches the latest panel of each part. Closed panels are not kept.
const panels=new Map()
if(typeof window!=='undefined')window.addEventListener('humanoit-projects-changed',()=>{
  for(const changed of panels.values())changed()
})

export function digitLibrary(ctx,part,{items,optional,current,capture,same,apply,thumbnail,list,save,rename,remove}){
  const side=ctx.side,feet=part==='foot',plural=feet?'feet':'hands',label=title(part)
  const target=side==='both'?'both '+plural:side+' '+part
  const poseKey=part+'PoseIncluded'
  const pose=()=>({pose:ctx[poseKey]??feet})
  const builtIn=[],custom=[]
  // Keep the existing foot library selectors while sharing the presentation.
  const cls=(suffix='')=>'digit-library'+suffix+' '+part+'-library'+suffix
  const grid=div(cls('-grid'))
  const own=div(cls('-grid')+' '+cls('-custom'))
  const search=attr(h('input'),{type:'search',placeholder:'Find a preset','aria-label':'Find saved '+part+' preset'})
  const count=span(cls('-count'))
  const empty=info('No presets match this name.')
  const saved=div('stack',div('split',count,search),own,empty)
  saved.hidden=true
  const problem=attr(info(''),{role:'alert'})
  const retry=button('Retry',async()=>{
    // A browser folder asks for access again, which needs this click.
    if(projectStore?.library?.state==='locked'&&projectStore.projectsName){
      try{await projectStore.authorize()}
      catch(e){problem.textContent=e.message;return}
    }
    reload()
  },'RefreshCw','link')
  const error=div('split',problem,retry)
  const reading=attr(info(stepText(1,1,'Reading saved presets…')),{role:'status'})
  error.hidden=true
  function refresh(){
    if(ctx.pending)return
    for(const {item,pick} of [...builtIn,...custom]){
      pressed(pick,same(ctx.s,item.identity,side,pose()))
    }
  }
  function filter(){
    const text=search.value.trim().toLowerCase()
    let visible=0
    for(const {card,item} of custom){
      card.hidden=!item.name.toLowerCase().includes(text)
      if(!card.hidden)visible++
    }
    empty.hidden=visible>0
    own.hidden=!visible
    own.scrollTop=0
  }
  search.oninput=filter

  // Library writes outlive the current panel. A late read must not put a
  // deleted entry back, or clear the list after a successful save.
  let revision=0
  async function reload(){
    const version=++revision
    error.hidden=true
    reading.hidden=false
    function show(entries){
      custom.length=0
      own.replaceChildren(...entries.map(item=>tile(item,true)))
      saved.hidden=!entries.length
      count.textContent='My presets · '+entries.length
      search.hidden=entries.length<=6
      search.value=''
      filter()
      refresh()
    }
    try{
      const entries=await list()
      if(!grid.isConnected||version!==revision)return
      show(entries)
    }catch(e){
      if(version!==revision)return
      // What could still be read stays usable.
      if(e.entries&&grid.isConnected)show(e.entries)
      else saved.hidden=true
      problem.textContent=e.message||'Could not load your presets.'
      error.hidden=false
    }finally{
      if(version===revision)reading.hidden=true
    }
  }
  panels.set(part,()=>{if(grid.isConnected)reload()})
  function editItem(action,item){
    const deleting=action==='Delete'
    // A save goes to the folder this dialog describes, or is refused.
    const folder=item?item.folder:projectStore?.library?.folder
    const {dialog,main,close}=ctx.modal(action+' '+part+' preset',{cls:cls('-dialog')})
    const input=attr(h('input'),{type:'text',maxlength:64,'aria-label':'Preset name',placeholder:'Preset name'})
    input.value=item?.name??''
    const cancel=button('Cancel',close,'','secondary')
    const issue=attr(info(''),{role:'alert'})
    const submit=button(deleting?'Delete':item?'Rename':'Save preset',async()=>{
      if(!deleting&&!input.value.trim()){
        issue.textContent='Enter a preset name.'
        input.focus()
        return
      }
      const busy=on=>{
        dialog.setAttribute('aria-busy',String(on))
        input.disabled=submit.disabled=cancel.disabled=dialog.querySelector('.modal-top button').disabled=on
      }
      busy(true)
      try{
        if(deleting)await remove(item.id,folder,item.updated)
        else if(item)await rename(item.id,input.value.trim(),folder,item.updated)
        else await save(input.value.trim(),capture(ctx.s,side),folder)
        close()
        ctx.notify(label+' preset '+(deleting?'deleted':item?'renamed':'saved to My presets'))
        await reload()
      }catch(e){
        busy(false)
        issue.textContent=e.message||'Could not update your presets.'
        if(!deleting)input.focus()
        // The list shows whether a change went through.
        reload()
      }
    },deleting?'Trash2':'Save','primary')
    dialog.oncancel=e=>{if(submit.disabled)e.preventDefault()}
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit.click()}}
    const gesture=feet?'skin details, resting curl and toe pose':'skin details and finger pose'
    if(deleting)main.append(h('p','','Delete “'+item.name+'” from '+(folder?'the Projects folder':'this browser')+
      '? Characters using this preset will keep their current '+plural+'.'))
    else{
      const where=folder?'in the Projects folder and to other browsers that use it':'in this browser'
      main.append(input,info(item?'This name is shown across projects '+where+'.':
        'Save '+target+' with shape, nails, '+gesture+'. Available to every project '+where+'.'))
    }
    main.append(issue,div('modal-bottom',cancel,submit))
    if(deleting)cancel.focus()
    else input.select()
  }
  function tile(item,personal){
    const pick=attr(button('',()=>{
      if(same(ctx.s,item.identity,side,pose()))return
      ctx.edit(s=>apply(s,item.identity,side,pose()))
    },'',cls('-pick'),item.description||item.name),{'aria-label':'Apply '+item.name+' to '+target})
    const thumb=attr(span(cls('-thumb'),thumbnail(ctx,item)),{'aria-hidden':true})
    const name=span(cls('-name'),item.name)
    if(!personal&&!optional&&items.length===1&&item.description){
      pick.classList.add('digit-library-featured')
      name.append(span('digit-library-description',item.description))
    }
    pick.append(thumb,name,icon('Check',12))
    if(personal&&(projectStore?.library?.state??'none')!=='none')
      pick.append(span('digit-library-place',item.folder?'Projects folder':'This browser'))
    const card=div(cls('-card'),pick)
    if(personal){
      const more=tool('Ellipsis',label+' preset options · '+item.name,()=>ctx.showMenu(more,[
        ['Rename preset','FileText',()=>editItem('Rename',item)],
        ['Share with the community','Upload',()=>sharePreset(ctx,plural,{name:item.name,data:item.identity})],
        ['Delete preset','Trash2',()=>editItem('Delete',item)]
      ]),cls('-menu'))
      card.append(more)
    }
    const cards=personal?custom:builtIn
    cards.push({item,pick,card})
    return card
  }
  const add=button('Save current',()=>editItem('Save'),'Plus','secondary small','Save '+target+' as a reusable '+part+' preset')
  const include=toggle(feet?'Include toe pose':'Include finger pose',pose().pose,on=>{ctx[poseKey]=on;refresh()})
  include.title=feet?'Turn off to keep the current toe bends and spread when applying a preset.':
    'Turn on to apply finger bends and spread. The wrist keeps its current pose.'
  for(const entry of items){
    if(!entry.packages){
      grid.append(tile(entry,false))
      continue
    }
    if(directLibrary){
      const ready=current?.()
      if(ready){grid.append(tile(ready,false));continue}
      const thumb=span(cls('-thumb')+' library-foot-icon',icon('Footprints',32))
      const pick=attr(h('button',cls('-pick'),thumb,
        span(cls('-name'),entry.name)),{'aria-label':'Apply '+entry.name+' to '+target})
      const card=div(cls('-card'),pick)
      pick.onclick=async()=>{
        const state=ctx.s
        pick.disabled=true
        thumb.replaceChildren(span('digit-preview-status',stepText(1,1,'Loading foot details…')))
        try{
          const item=await optional()
          if(!card.isConnected||state!==ctx.s)return
          card.replaceWith(tile(item,false))
          if(!same(state,item.identity,side,pose()))ctx.edit(s=>apply(s,item.identity,side,pose()))
          refresh()
        }catch(error){ctx.error(error)}
        finally{pick.disabled=false;thumb.replaceChildren(icon('Footprints',32))}
      }
      grid.append(card)
      continue
    }
    const note=info('')
    const retry=button('Retry',()=>load(),'RefreshCw','link')
    const status=div(cls('-card')+' digit-library-setup',span('',entry.name),note,retry)
    grid.append(status)
    async function load(){
      retry.hidden=true
      note.textContent=stepText(1,1,'Checking local files…')
      try{
        const item=await optional()
        if(!status.isConnected)return
        status.replaceWith(tile(item,false))
        refresh()
      }catch{
        note.textContent='Download both Footsie 2 packages in Settings → Integrations → Packages.'
        retry.hidden=false
      }
    }
    load()
  }
  ctx.watch(refresh)
  reload()
  return attr(div(cls()+' stack',titleRow(label+' identity',add),grid,reading,saved,error,include),
    {role:'group','aria-label':label+' identity presets'})
}
