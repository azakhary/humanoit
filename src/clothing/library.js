import {translate} from '../app/i18n/engine.js'
import {attr,button,div,h,info,span,titleRow,tool} from '../app/ui.js'
import {nightLooks} from '../content/night.js'
import {makeLook} from './atelier.js'
import {thumbnail} from '../app/photo.js'
import {listOutfits,removeOutfit,saveOutfit} from '../app/storage.js'
import {outfitStore} from '../platform/outfit-library.js'
import {changeTop,outfitName,wearOutfit} from './outfits.js'

const store=outfitStore()
const blocked='Companion does not open saved outfits yet. New outfits stay in this browser.'
// Only the latest Library page listens for a change of the folder.
let folderChanged
if(typeof window!=='undefined')window.addEventListener('humanoit-projects-changed',()=>folderChanged?.())

async function remember(ctx){
  const {wardrobe,hairHistoryId,look}=ctx.s
  if(!hairHistoryId||!outfitName(wardrobe)||look.clothing===false)return
  try{
    const thumb=ctx.clothing.committed(()=>thumbnail(ctx))
    await saveOutfit(wardrobe,thumb,hairHistoryId)
    // The open Library page, if any, refreshes its list.
    ctx.clothing.recentChanged?.(hairHistoryId)
  }catch{ctx.notify('Could not update recent outfits.',true)}
}
// Run a Library edit and leave the page open. False if the editor refused it
// or rolled it back, which replaces the project without throwing.
export function editInPlace(ctx,write){
  const project=ctx.s
  let done=false
  ctx.edit(s=>{
    write(s)
    done=true
  })
  return done&&ctx.s===project
}
export function switchTop(ctx,id){
  remember(ctx)
  ctx.edit(s=>{
    changeTop(s.wardrobe,id)
    s.look.clothing=true
    s.look.shade='studio'
    ctx.clothing.showOutfit()
  },'commit',{panel:true})
}

function card(label,thumb,apply,action='Wear outfit'){
  const image=attr(h('img'),{src:thumb,alt:''})
  const pick=attr(button('',apply,'','outfit-card',label),{'aria-label':action+' · '+label})
  pick.append(image,span('',label))
  return pick
}
function applyOutfit(ctx,data){
  const ui=ctx.clothing
  if(!ui.confirmReplace())return
  remember(ctx)
  let restoreTests,next
  const done=editInPlace(ctx,s=>{
    wearOutfit(s,data)
    // A recent look may reuse the same garment IDs. Drop the old test
    // only after the replacement has passed validation.
    next=s.wardrobe
    restoreTests=ui.clearTests()
  })
  if(restoreTests&&next!==ctx.s.wardrobe){
    restoreTests()
    ctx.draw(false,false,true)
    ctx.repaint()
  }
  if(done)ui.showWorn(ctx.s.wardrobe.selected)
}
export function featuredLooks(ctx){
  const looks=nightLooks.map(look=>{
    let next
    const recipe=()=>next??=makeLook(look,ctx.runtime.root)
    const pick=card(look.name,'./thumbs/garments/look-'+look.ref+'.webp',()=>applyOutfit(ctx,recipe()))
    return ctx.clothing.prepareCard(pick,recipe,'look:'+look.ref)
  })
  return div('stack',titleRow('After Hours',span('hint',looks.length+' outfits')),
    div('featured-looks',looks),info('Wearing an outfit replaces all clothing layers.'))
}
export function saveOutfitButton(ctx,saved){
  const ui=ctx.clothing
  const save=button('Save outfit to library',()=>{
    // The outfit goes to the place this dialog describes, or is refused.
    const {state,folder}=store.place()
    const {dialog,main,close}=ctx.modal('Save outfit to library')
    const name=attr(h('input','hair-name'),{'aria-label':'Outfit name',maxlength:64})
    name.value=outfitName(ctx.s.wardrobe)
    const cancel=button('Cancel',close,'','secondary')
    const issue=attr(info(''),{role:'alert'})
    const busy=on=>{
      dialog.setAttribute('aria-busy',String(on))
      name.disabled=submit.disabled=cancel.disabled=dialog.querySelector('.modal-top button').disabled=on
    }
    const submit=button('Save outfit',async()=>{
      if(!name.value.trim())return name.focus()
      busy(true)
      try{
        const {wardrobe}=ctx.s
        const thumb=ui.committed(()=>thumbnail(ctx))
        const row=await store.save(wardrobe,thumb,name.value,folder)
        close()
        saved?.(row)
        ctx.notify('Saved '+row.name+(row.folder?' to the Projects folder.':' for all projects in this browser.'))
      }catch(e){
        busy(false)
        // A second Escape closes the dialog of a running save.
        if(dialog.open){
          issue.textContent=e.message
          name.focus()
        }else ctx.error(e)
        // The list shows whether the outfit was saved after all.
        saved?.()
      }
    },'Save','primary')
    dialog.oncancel=e=>{if(submit.disabled)e.preventDefault()}
    name.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)submit.click()}}
    const note='Includes hidden alternatives, materials, baked drapes and baked damage.'+
      (ui.hasDraft()?' Unbaked damage tests stay in the editor.':'')
    main.append(name,info(note))
    if(state!=='none')main.append(info(state==='browser'?blocked:
      'Saved in the Projects folder for every browser that uses it.'))
    main.append(issue,div('modal-bottom',cancel,submit))
    name.select()
  },'Save','secondary fill')
  // A held Enter repeats after the dialog closes and focus returns here.
  save.onkeydown=e=>{if(e.repeat&&e.key==='Enter')e.preventDefault()}
  ctx.watch(()=>{save.disabled=!outfitName(ctx.s.wardrobe)||ctx.s.look.clothing===false})
  return save
}
export function outfitLibrary(ctx){
  const ui=ctx.clothing
  // Saving under a new name changes the id without a redraw.
  const scope=()=>ctx.s.hairHistoryId
  const recent=div('outfit-grid'),saved=div('outfit-grid')
  const history=div('stack',titleRow('Recent outfits',span('hint','This project')),recent)
  history.hidden=true
  const shown=new Map()
  function tile(row,project){
    // An outfit of the folder is read when its card is chosen, and not kept.
    let data
    const pick=card(row.name,row.thumb,()=>{
      const worn=row.folder?data:row.data
      data=undefined
      if(worn)applyOutfit(ctx,worn)
    })
    const load=row.folder&&(async()=>{
      data=undefined
      try{data=await store.load(row)}
      catch(e){ctx.error(e)}
    })
    ui.prepareCard(pick,undefined,(project?'recent:':row.folder?'saved:folder:':'saved:')+row.id,false,load)
    if(!project&&store.place().state!=='none')
      pick.append(span('digit-library-place',row.folder?'Projects folder':'This browser'))
    const box=div('outfit-tile',pick)
    const remove=tool('Trash2','Remove '+row.name+' from '+(project?'recent outfits':'library'),async()=>{
      const from=project?'recent outfits':store.place().state==='none'?'the library':
        row.folder?'the Projects folder':'this browser'
      if(!window.confirm(translate('Remove “'+row.name+'” from '+from+'? Saved projects keep their copies.')))return
      try{
        if(project)await removeOutfit(row,scope())
        else{
          await store.remove(row)
          box.remove()
        }
      }catch(e){
        ctx.error(e)
        if(project)return
      }
      // A list read before this must not draw the tile again.
      if(project)showRecent()
      else refresh()
    },'outfit-remove')
    box.append(remove)
    // A new bake on a hidden layer keeps the same recent outfit ID. Keep
    // the button and focus, but wear and delete the latest stored record.
    return {box,update(next){
      if(next.thumb!==row.thumb)pick.querySelector('img').src=next.thumb
      row=next
    }}
  }
  // Tiles which stay keep their place, so a second click lands on the same outfit.
  let asked=0
  function showRecent(){
    const ask=++asked,id=scope()
    if(!id){
      shown.clear()
      recent.replaceChildren()
      history.hidden=true
      return
    }
    listOutfits(id).then(rows=>{
      // A later request may answer first.
      if(ask!==asked||id!==scope()||!recent.isConnected)return
      const ids=new Set(rows.map(row=>row.id)),gone=[]
      for(const [key,{box}] of shown)if(!ids.has(key)){
        shown.delete(key)
        gone.push(box)
      }
      for(const row of rows){
        const current=shown.get(row.id)
        if(current){current.update(row);continue}
        const entry=tile(row,true),old=gone.shift()
        shown.set(row.id,entry)
        if(old)old.replaceWith(entry.box)
        else recent.append(entry.box)
      }
      for(const box of gone)box.remove()
      history.hidden=!recent.childElementCount
    }).catch(e=>ctx.error(e))
  }
  const notice=info(blocked)
  const problem=attr(info(''),{role:'alert'})
  const retry=button('Retry',async()=>{
    // A browser folder asks for access again, which needs this click.
    if(store.place().state==='locked'){
      try{await store.authorize()}
      catch(e){problem.textContent=e.message;return}
    }
    refresh()
  },'RefreshCw','link')
  const error=div('split',problem,retry)
  // A late list must not replace a newer one.
  let revision=0
  async function refresh(){
    const version=++revision
    notice.hidden=store.place().state!=='browser'
    error.hidden=true
    let rows,failure
    try{rows=await store.list()}
    catch(e){
      // What could still be read stays usable.
      rows=e.entries
      failure=e
    }
    if(version!==revision)return
    if(failure){
      problem.textContent=failure.message
      error.hidden=false
    }
    if(saved.isConnected)saved.replaceChildren(...rows.map(row=>tile(row,false).box))
  }
  const save=saveOutfitButton(ctx,refresh)
  folderChanged=()=>{if(saved.isConnected)refresh()}
  refresh()
  ui.recentChanged=id=>{if(id===scope()&&recent.isConnected)showRecent()}
  showRecent()
  return div('stack outfit-library',titleRow('Saved outfits',span('hint','All projects')),save,
    info('Choosing an outfit replaces all current layers.'),notice,error,saved,history)
}
