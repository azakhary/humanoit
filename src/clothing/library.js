import {translate} from '../app/i18n/engine.js'
import {attr,button,div,h,info,span,titleRow,tool} from '../app/ui.js'
import {nightLooks} from '../content/night.js'
import {makeLook} from './atelier.js'
import {thumbnail} from '../app/photo.js'
import {listOutfits,removeOutfit,saveOutfit} from '../app/storage.js'
import {changeTop,outfitName,wearOutfit} from './outfits.js'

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
    const {main,close}=ctx.modal('Save outfit to library')
    const name=attr(h('input','hair-name'),{'aria-label':'Outfit name',maxlength:64})
    name.value=outfitName(ctx.s.wardrobe)
    const submit=button('Save outfit',async()=>{
      if(!name.value.trim())return name.focus()
      submit.disabled=true
      try{
        const {wardrobe}=ctx.s
        const thumb=ui.committed(()=>thumbnail(ctx))
        const row=await saveOutfit(wardrobe,thumb,null,name.value)
        close()
        saved?.(row)
        ctx.notify('Saved '+row.name+' for all projects in this browser.')
      }catch(e){ctx.error(e)}
      finally{submit.disabled=false}
    },'Save','primary')
    name.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)submit.click()}}
    const note='Includes hidden alternatives, materials, baked drapes and baked damage.'+
      (ui.hasDraft()?' Unbaked damage tests stay in the editor.':'')
    main.append(name,info(note),div('modal-bottom',button('Cancel',close,'','secondary'),submit))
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
    const pick=card(row.name,row.thumb,()=>applyOutfit(ctx,row.data))
    ui.prepareCard(pick,undefined,(project?'recent:':'saved:')+row.id)
    const box=div('outfit-tile',pick)
    const remove=tool('Trash2','Remove '+row.name+' from '+(project?'recent outfits':'library'),async()=>{
      if(!window.confirm(translate('Remove “'+row.name+'” from '+(project?'recent outfits':'the library')+'? Saved projects keep their copies.')))return
      try{
        await removeOutfit(row,project?scope():null)
        if(project)showRecent()
        else box.remove()
      }catch(e){ctx.error(e)}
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
  const save=saveOutfitButton(ctx,row=>{
    if(saved.isConnected)saved.prepend(tile(row,false).box)
  })
  listOutfits().then(rows=>{
    if(saved.isConnected)saved.prepend(...rows.map(row=>tile(row,false).box))
  }).catch(e=>ctx.error(e))
  ui.recentChanged=id=>{if(id===scope()&&recent.isConnected)showRecent()}
  showRecent()
  return div('stack outfit-library',titleRow('Saved outfits',span('hint','All projects')),save,
    info('Choosing an outfit replaces all current layers.'),saved,history)
}
