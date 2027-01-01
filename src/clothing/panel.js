import {rigidClearanceMessage} from './project-geometry.js'
import {digitNames,digitLabel} from '../extremities/measure.js'
import {garmentSupport} from './support.js'
import {hasClothing} from './visibility.js'
import {garmentDevice,pulloverOptimizer} from './cloth-host.js'
import {editInPlace,featuredLooks,outfitLibrary,switchTop} from './library.js'
import {accessoryPresets,addAccessory,addClassicTrousers,garmentPresets,presetRegions,wearAccessorySet,wearGarmentPreset,wornPreset} from './atelier.js'
import {browserAccessories,installedAccessories} from '../content/accessory-library.js'
import {communityAccessories} from '../app/community.js'
import {accessoryEditor,accessoryThumbnail} from './accessory-editor.js'
import {attr,button,choose,div,h,icon,info,pressed,readFile,section,select,span,titleRow,toggle,tool} from '../app/ui.js'
import {addGarment,checkTextureRoleEdit,createWardrobe,duplicateGarment,fabrics,moveGarment,removeGarment,
  resetRegion,selectedGarment,setBandDigit,setFabric,templates} from './wardrobe.js'
import {applyZfab} from './wardrobe-zfab.js'
import {draftTrousers} from './trousers.js'
import {garmentFields} from './panel-fields.js'
import {damageRegions,supportsContact,isTop,garmentSlot,usesPulloverGrid} from './definitions.js'
import './panel.css'

function visible(s){s.look.clothing=true;s.look.shade='studio'}
const testNote='Test changes · excluded from saves and exports'
const pageSize=12

// A repeated click on a visible piece only selects its layer.
export function wearCard(ctx,preset,wearer){
  // A community package chooses its own ids, which may match a built-in one.
  const worn=preset.accessory?undefined:wornPreset(ctx.s.wardrobe,preset.id)
  if(worn?.visible&&ctx.s.look.clothing!==false&&ctx.s.look.shade==='studio')
    return ctx.clothing.showWorn(worn.id)
  let added
  if(editInPlace(ctx,s=>{
    added=preset.accessory?addAccessory(s,preset):wearGarmentPreset(s,preset.id,wearer)
  }))ctx.clothing.showWorn(added.id)
}
// The hover view of a card, tried on copies of the layers.
export function cardPreview(ctx,id,event){
  const wardrobe=ctx.s.wardrobe
  const state={look:{},wardrobe:wardrobe&&{...wardrobe,items:wardrobe.items.map(i=>({...i}))}}
  wearGarmentPreset(state,id,{stack:!!event?.shiftKey})
  return state.wardrobe
}

function imports(ctx){
  const ui=ctx.clothing
  const block=button('Add block to pattern',()=>ui.importGarment(true),'Plus','link')
  // The Library selects a worn piece without a redraw.
  ctx.watch(()=>{block.hidden=selectedGarment(ctx.s.wardrobe)?.type!=='custom'})
  const file=div('garment-files',
    button('Garment or 2D block (.zmod)',()=>ui.importGarment(),'FileJson2','link'),
    block,
    button('Fit GLB',()=>ctx.addGarment('outer'),'FileBox','link'))
  file.hidden=true
  const load=attr(button('Import',()=>{
    file.hidden=!file.hidden
    load.setAttribute('aria-expanded',String(!file.hidden))
  },'Upload','secondary small'),{'aria-expanded':'false'})
  return {load,file}
}

export function garmentLibrary(ctx){
  const {load,file}=imports(ctx)
  const add=apply=>ctx.edit(s=>{
    apply(s)
    ctx.clothing.showOutfit()
  },'commit',{panel:true})
  const wearer=()=>({body:ctx.runtime.root,frame:ctx.model})
  function supported(pick,item){
    const support=garmentSupport(ctx.runtime?.root,ctx.model,item,ctx.s.engine)
    if(support.status!=='available'){
      pick.disabled=true
      pick.title=support.reason
    }
    return pick
  }
  function card(preset){
    const {id,name,type,accessory}=preset
    const image=type==='accessory'?accessoryThumbnail(accessory.design):attr(h('img'),{src:'./thumbs/garments/'+(preset.slot?id:type)+'.webp',alt:''})
    const pick=button('',event=>wearCard(ctx,preset,{...wearer(),stack:!!event?.shiftKey}),
      '','garment-template','Add '+name+(accessory?'':' · Shift-click to layer over existing garments'))
    pick.append(image,span('',name,icon('Plus',14)))
    supported(pick,preset)
    if(!pick.disabled){
      if(preset.slot)pick.classList.add('garment-product')
      const key=accessory?'accessory:'+accessory.packageId+':'+accessory.version+':'+id:'garment:'+id
      ctx.clothing.prepareCard(pick,preset.slot&&!preset.sewn?event=>cardPreview(ctx,id,event):undefined,key,!!preset.sewn)
    }
    return attr(pick,{'aria-label':'Add '+name})
  }
  function collection(pack){
    const n=pack.designs.length
    const all=n>1&&button(n===4?'Add all four':'Add all '+n,()=>{
      if(editInPlace(ctx,s=>wearAccessorySet(s,pack)))ctx.clothing.showWorn(ctx.s.wardrobe.selected)
    },'Plus','secondary small')
    if(all)ctx.clothing.prepareCard(all,undefined,'set:'+pack.id+':'+pack.version)
    return all?[titleRow(pack.title,all)]:[]
  }
  const remote=div('stack')
  remote.hidden=true
  installedAccessories().then(packs=>{
    if(!remote.isConnected)return
    // Only append, so tiles under the pointer stay where they are.
    presets.push(...packs.flatMap(packed))
    const rows=packs.flatMap(collection)
    if(rows.length){
      remote.hidden=false
      remote.append(...rows)
    }
    fill()
  })
  const custom=()=>add(s=>{
    addGarment(s.wardrobe??=createWardrobe(),'custom')
    visible(s)
  })
  const trousers=()=>add(s=>{
    const pattern=draftTrousers(ctx.runtime.root,ctx.model)
    addClassicTrousers(s,pattern)
    visible(s)
  })
  const packed=pack=>accessoryPresets(pack).map(preset=>({...preset,title:pack.title}))
  const local=browserAccessories(communityAccessories).active()
  const presets=[...garmentPresets.filter(p=>!p.accessory),...local.flatMap(packed)]
  function tile(preset){
    const pick=card(preset)
    if(preset.title&&!pick.disabled)pick.title+=' · '+preset.title
    return pick
  }
  const pieces=div('garment-library')
  const empty=info('No matches')
  const categories={All:[],Tops:['coat','base','top'],Bottoms:['bottom','stocking'],Dresses:['dress'],
    Shoes:['feet'],Accessories:['hat','eyes','collar','neck','belt','ribbon'],Jewelry:['jewelry']}
  function matches(p){
    const slots=categories[ctx.garmentCategory]
    const slot=p.accessory?'jewelry':p.slot??garmentSlot(p.type)??p.type
    const fits=ctx.garmentWearer==='All'||!p.for||p.for===ctx.garmentWearer.toLowerCase()
    return fits&&(!slots.length||slots.includes(slot))
  }
  function fill(){
    const rows=presets.filter(matches)
    pieces.append(...rows.slice(pieces.childElementCount,ctx.garmentCount).map(tile))
    more.hidden=rows.length<=ctx.garmentCount
    empty.hidden=rows.length>0
  }
  function refilter(){
    ctx.garmentCount=pageSize
    pieces.replaceChildren()
    fill()
  }
  const more=button('Show more',()=>{
    const from=pieces.childElementCount
    ctx.garmentCount+=pageSize
    fill()
    // The button may be gone now, so keyboard users move on to the new tiles.
    const added=Array.from(pieces.children).slice(from)
    added.find(pick=>!pick.disabled)?.focus({preventScroll:true})
  },'Plus','secondary small')
  // Kept on ctx so a rebuilt page remembers them and projects never save them.
  ctx.garmentCount??=pageSize
  const filter=select('Garment category',Object.keys(categories),ctx.garmentCategory??='All',value=>{
    ctx.garmentCategory=value
    refilter()
  })
  const wearers=choose('Garment wearer',['All','Women','Men'],ctx.garmentWearer??='All',value=>{
    ctx.garmentWearer=value
    for(const b of wearers.children)pressed(b,b.dataset.id===value)
    refilter()
  })
  fill()
  return div('param-body garment-inspector',div('garment-header stack',
    toggle('Stay in Library',ctx.keepClothingLibraryOpen,value=>{ctx.keepClothingLibraryOpen=value}),
    featuredLooks(ctx),titleRow('Add garment',filter),wearers,pieces,empty,more,
    div('garment-sources',button('New accessory',()=>accessoryEditor(ctx),'Plus','secondary small'),
      button('Packages',()=>ctx.preferences('packages'),'Box','secondary small')),
    local.map(collection),remote,
    div('garment-sources',load,supported(button('New pattern',custom,'Plus','secondary small'),{type:'custom'})),file,
    supported(button('Draft classic trousers',trousers,'Plus','secondary small'),{type:'custom'}),
    outfitLibrary(ctx)))
}

function header(ctx,items){
  const {load,file}=imports(ctx)
  const open=button('Add garment',()=>ctx.switchSub('Library'),'Plus','primary small')
  const box=div('garment-header stack',titleRow('Layers',div('garment-actions',load,open)),file)
  if(items.length){
    box.append(div('garment-layers',items.map((item,i)=>layer(ctx,item,i,items))))
  }else box.append(info('No layers yet. Add a garment from the library or import your own.'))
  if(hasClothing(ctx.s)&&(ctx.s.look.clothing===false||ctx.s.look.shade!=='studio')){
    box.append(button(ctx.s.look.clothing===false?'Show clothing':'View materials',
      ()=>ctx.edit(visible,'commit',{panel:true}),'Eye','secondary fill'))
  }
  return box
}

function targetLabel(item){
  const hand=digitNames('Hands').includes(item.digit)
  const label=item.digit?digitLabel(hand?'Hands':'Feet',item.digit):'Ankle'
  return (item.side==='both'?'L + R':item.side[0].toUpperCase())+' · '+label
}
// The stack reads outside to inside. A drag previews the destination only.
// The actual move is a single undoable edit on release, including on touch.
function layer(ctx,item,index,items){
  const isActive=ctx.s.wardrobe.selected===item.id
  const isShown=item.visible!==false
  const patch=span('garment-swatch')
  ctx.watch(()=>{patch.style.backgroundColor=item.regions.whole.material.color})
  const choice=pressed(button('',()=>ctx.clothing.select(item.id,item.region),'','garment-pick',item.name),isActive)
  const fabric=item.regions.whole.zfab?.name||fabrics[item.regions.whole.fabric]?.name
  const type=span('garment-type',templates[item.type].surface==='jewelry'?targetLabel(item):item.side==='both'&&templates[item.type].side?'Linked pair':fabric)
  choice.append(patch,span('garment-title',item.name),type)
  choice.setAttribute('aria-label',item.name)
  if(!isActive&&damageRegions(item).length){
    const label=type.textContent
    ctx.watch(()=>{
      const dirty=ctx.clothing.hasDraft(item.id)
      type.textContent=dirty?'Test changes':label
      type.classList.toggle('garment-test-note',dirty)
      choice.title=dirty?item.name+' · '+testNote:item.name
    })
  }
  const update=fn=>ctx.edit(s=>fn(s.wardrobe,s),'commit',{panel:true})
  const eye=tool(isShown?'Eye':'EyeOff',(isShown?'Hide ':'Show ')+item.name,()=>update((wardrobe,s)=>{
    const target=wardrobe.items.find(x=>x.id===item.id)
    target.visible=!isShown
    if(target.visible)visible(s)
  }))
  const swap=!isShown&&isTop(item)&&items.some(i=>isTop(i)&&i.visible)?
    tool('ArrowRightLeft','Wear '+item.name+' instead',()=>switchTop(ctx,item.id)):null
  const grip=attr(h('button','garment-grip'),{'aria-label':'Move '+item.name,title:'Drag or press ↑ / ↓ to reorder'})
  grip.disabled=items.length<2
  const row=div('garment-layer',grip,choice,swap,eye)
  row.classList.toggle('invisible-garment',!isShown)
  row.classList.toggle('active',isActive)
  const move=target=>{
    if(target<0||target>=items.length||target===index)return
    update(wardrobe=>moveGarment(wardrobe,item.id,target))
  }
  grip.onkeydown=e=>{
    const d=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0
    if(!d)return
    e.preventDefault()
    move(index+d)
    const active=document.querySelectorAll('.garment-grip')[Math.min(items.length-1,Math.max(0,index+d))]
    active?.focus()
  }
  grip.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return
    const list=[...row.parentElement.children]
    let target=index
    const clear=()=>list.forEach(el=>el.classList.remove('insert-before','insert-after'))
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove=event=>{
      clear()
      const y=event.clientY
      target=list.findIndex(el=>el.getBoundingClientRect().bottom>=y)
      if(target===-1)target=list.length-1
      if(target!==index)list[target].classList.add(target<index?'insert-before':'insert-after')
    }
    grip.onpointerup=()=>move(target)
    grip.onlostpointercapture=()=>{
      clear()
      grip.onpointerup=grip.onpointermove=null
    }
  }
  return row
}

// Region resets keep the garment ID. Release its test only after the edit
// has run, and reattach it if the editor rolls back a failed scene update.
function replaceSettings(ctx,item,change){
  const ui=ctx.clothing,project=ctx.s
  if(!ui.confirmReplace(item.id))return
  let restore
  ctx.edit(s=>{
    change(s.wardrobe)
    if(damageRegions(item).length)restore=ui.clearTests(item.id)
  },'commit',{panel:true})
  if(restore&&project!==ctx.s){
    restore()
    ctx.draw(false,false,true)
    ctx.repaint()
  }
}

function garmentHeader(ctx,item,key){
  const ui=ctx.clothing
  const edit=fn=>ctx.edit(s=>fn(s.wardrobe,s),'commit',{panel:true})
  const name=attr(h('input','garment-name'),{'aria-label':'Garment name',maxlength:80,spellcheck:false,title:'Rename garment'})
  name.value=item.name
  name.onkeydown=e=>{
    if(e.key==='Enter')name.blur()
    if(e.key==='Escape'){e.stopPropagation();name.value=item.name;name.blur()}
  }
  name.onchange=()=>{
    const value=name.value.trim()
    if(value&&value!==item.name)ctx.edit(s=>{selectedGarment(s.wardrobe).name=value},'commit',{scene:false,panel:true})
    else name.value=item.name
  }
  const save=tool('Download','Save garment',()=>ui.saveGarment())
  const duplicate=tool('Copy','Duplicate garment',()=>edit(wardrobe=>{
    duplicateGarment(wardrobe,item.id)
    ui.draftSelection=null
  }))
  const remove=tool('Trash2','Remove garment',()=>replaceSettings(ctx,item,wardrobe=>{
    removeGarment(wardrobe,item.id)
    ui.draftSelection=null
  }),'garment-remove')
  const pattern=item.pattern?pressed(button('Pattern',()=>ui.togglePattern(),'Columns2','secondary small'),ui.pattern):null
  const metal=templates[item.type].surface==='jewelry'
  const side=metal||!templates[item.type].side?null:select('Wear on',[['both','Both legs'],['left','Left leg'],['right','Right leg']],item.side,
    value=>edit(wardrobe=>{selectedGarment(wardrobe).side=value}),'garment-side')
  const region=item.regions[key]
  const list=Object.entries(item.regions).map(([k,r])=>[k,r.name])
  const pick=value=>ui.select(item.id,value)
  const regions=list.length>5||list.some(([,n])=>n.length>12)?
    select('Garment region',list,key,pick):
    choose('Garment region',list,key,pick,'garment-regions')
  const presets=region.zfab?{imported:region.zfab.name,...fabrics}:fabrics
  const preset=select('Fabric preset',presets,region.zfab?'imported':region.fabric,id=>{
    if(id!=='imported')edit(wardrobe=>{
      const target=selectedGarment(wardrobe),change=i=>setFabric(i,key,id)
      checkTextureRoleEdit(wardrobe,target,change)
      change(target)
    })
  })
  preset.title='Replace fabric and shader settings, keeping the dye'
  const load=item.pattern?tool('Upload','Import fabric (.zfab)',async()=>{
    const file=await readFile('.zfab')
    if(!file||!load.isConnected)return
    if(file.size>32000000)return ctx.notify('Choose a .zfab smaller than 32 MB.',true)
    try{
      const data=await file.arrayBuffer()
      if(load.isConnected)edit(wardrobe=>applyZfab(selectedGarment(wardrobe),key,data))
    }catch(e){ctx.notify(e.message||'Could not read that fabric.',true)}
  }):null
  const scope=key==='whole'&&list.length>1?'All regions':region.name
  const header=div('stack garment-controls',
    div('split',name,div('garment-actions',pattern,side,save,duplicate,remove)),
    !metal&&regions,!metal&&div('split',span('garment-title',scope),div('garment-actions garment-fabric',icon('SwatchBook'),preset,load)))
  if(metal){
    const digits=['Hands','Feet'].flatMap(area=>digitNames(area).map(d=>[d,digitLabel(area,d)]))
    const target=item.digit?select('Finger or toe',digits,item.digit,
      value=>edit(w=>setBandDigit(selectedGarment(w),value))):span('garment-title','Ankle')
    const sides=select('Wear on',[['right','Right'],['left','Left'],['both','Both sides']],item.side,
      value=>edit(w=>{selectedGarment(w).side=value}))
    const focus=tool('Focus','Frame jewelry',()=>{
      const hand=digitNames('Hands').includes(item.digit)
      const crop=hand?(item.side==='both'?'handPair':'hands'):'feet'
      ctx.side=item.side
      const layer=ui.instances().find(r=>r.item.id===item.id)
      if(!layer||item.side==='both'||ctx.dom.references.active)return ctx.focus(crop)
      ctx.crop=crop
      ctx.view.focus(crop,item.digit?'surface':'front',false,item.side)
      const mesh=layer.instance.group.children[0]
      const {center,radius}=mesh.geometry.boundingSphere
      const target=center.clone().applyMatrix4(mesh.matrix)
      const extent=item.digit?radius*1.65:radius
      ctx.view.detail([-extent,extent].map(dx=>[target.x+dx,target.y,target.z]))
    })
    header.append(div('split jewelry-target',target,sides,focus),
      button('Save variation to library',()=>accessoryEditor(ctx,item),'Copy','link'))
  }
  if((templates[item.type].fitted||item.pattern)&&item.visible&&ctx.s.look.clothing!==false)header.append(drapeControls(ctx,item))
  if(region.zfab)header.append(info('Physical controls approximate this fabric. The original coefficients are saved with it.'))
  if(item.visible===false)header.append(button('Show '+item.name,()=>edit((wardrobe,s)=>{
    selectedGarment(wardrobe).visible=true;visible(s)
  }),'Eye','secondary'))
  return header
}

function drapeControls(ctx,item){
  const ui=ctx.clothing,busy=ui.baking===item.id
  const status=attr(span('garment-title'),{'aria-live':'polite'})
  const start=button(busy?'Cancel':item.drape?'Rebake':'Bake drape',
    busy?ui.cancelBake:ui.bakeDrape,busy?'X':'Layers','secondary small',
    busy?'Cancel this NeDO bake':'Settle this garment against the current pose with NeDO and save its shape')
  start.disabled=!!ui.baking&&!busy
  const remove=item.drape&&!busy?tool('Trash2','Clear baked drape',()=>ctx.edit(s=>{
    ui.clearRest(item.id)
    delete selectedGarment(s.wardrobe).drape
  },'commit',{panel:true})):null
  ctx.watch(()=>{
    const optimizer=usesPulloverGrid(item.type)?pulloverOptimizer():'cpu'
    const device=item.pattern?garmentDevice():optimizer==='metal'?'Metal + CPU':optimizer==='cpu'?'CPU':'Automatic'
    status.title=ui.restError(item.id)||('NeDO · '+device)
    status.textContent=busy?'Settling…':ui.restStatus(item.id)??(item.drape?ui.baked(item.id)?'Baked':'Fit changed':device)
  })
  return div('split garment-bake',div('garment-actions',span('','NeDO'),status),div('garment-actions',start,remove))
}

// Keep a changed test visible even when a hit moves the inspector to a
// different region. These commands always address the whole selected item.
function damageControls(ctx,item,active){
  const ui=ctx.clothing
  const status=attr(span('garment-stats'),{'aria-live':'polite'})
  const changes=info(testNote)
  changes.classList.add('garment-test-note')
  const reason=info('')
  const bake=button('Bake damage',()=>ui.bakeDamage(),'Layers','primary small',
    'Save all tears and repairs on this garment, across both sides')
  const reset=button('Reset test',()=>ui.resetTest(),'RotateCcw','secondary small',
    'Discard this test and release its pins. Keep baked damage.')
  const restore=button('Restore intact',()=>ui.restoreIntact(),'','link',
    'Remove baked damage from this garment. Undo to restore it.')
  const root=div('garment-test stack',div('split',status,restore),changes,
    div('garment-actions',bake,reset),reason)
  function refresh(){
    const state=ui.damageStatus(item.id)
    root.hidden=active!=='Damage'&&!state.dirty&&!state.pins
    if(root.hidden)return
    const {openings,runs}=state
    const counts=openings+' opening'+(openings===1?'':'s')+' · '+runs+' run'+(runs===1?'':'s')
    const label=(state.dirty?'Test':state.baked?'Baked':'Intact')+' · '+counts
    if(status.textContent!==label)status.textContent=label
    changes.hidden=!state.dirty
    bake.disabled=!state.canBake
    reset.disabled=!state.canReset
    restore.hidden=active!=='Damage'&&!state.baked
    restore.disabled=!state.canRestore
    const message=ctx.pending?'':state.blockedReason||''
    if(reason.textContent!==message)reason.textContent=message
  }
  ctx.watch(refresh)
  return {root,refresh}
}

function inspection(ctx,item,key,test){
  const ui=ctx.clothing
  const legend=div('garment-legend')
  function showLegend(){
    const labels={
      strain:['−26%','Rest','+33%'],
      contact:['Clear','Contact','Firm'],
      damage:['Intact','Damage','Broken']
    }[ui.overlay]
    legend.hidden=!labels
    if(labels)legend.replaceChildren(span('',labels[0]),span('',labels[1]),span('',labels[2]))
  }
  showLegend()
  const overlays=[['none','Shaded'],['strain','Strain'],['contact','Contact']]
  if(test)overlays.push(['damage','Damage'])
  const map=choose('Garment overlay',overlays,ui.overlay,v=>{
    ui.overlay=v
    showLegend()
    for(const b of map.children)pressed(b,b.dataset.id===v)
  })
  for(const button of map.children)button.setAttribute('aria-label',button.textContent+' overlay')
  const stretch=span(''),damage=span('')
  const warning=info('')
  warning.hidden=true
  const stats=div('split garment-stats',stretch,damage)
  const refresh=()=>{
    if(!stats.isConnected)return
    const value=ui.diagnostics(item.id)
    const display=v=>Number.isFinite(v)?Math.round(v*100)+'%':'—'
    stretch.textContent='Peak stretch　'+display(value?.strain)
    damage.textContent=test?'Damage　'+display(value?.damage):'Contact　'+display(value?.contact)
    const issues=value?.rigidClearance??[]
    warning.hidden=!issues.length
    warning.textContent=rigidClearanceMessage(item.name,issues)
    test?.refresh()
    setTimeout(refresh,220)
  }
  queueMicrotask(refresh)
  const reset=button('Reset '+(key==='whole'?'garment':item.regions[key].name.toLowerCase()),()=>replaceSettings(ctx,item,wardrobe=>{
    resetRegion(selectedGarment(wardrobe),key,presetRegions(item))
  }),'RotateCcw','link','Restore original settings for this region')
  return div('stack garment-inspection',div('split',h('h3','','Inspect'),reset),map,legend,stats,warning)
}

export function clothingPanel(ctx,legacyPanel){
  const wardrobe=ctx.s.wardrobe,items=wardrobe?.items||[]
  const area=div('param-body garment-inspector',header(ctx,items))
  const ui=ctx.clothing,item=wardrobe&&selectedGarment(wardrobe)
  const {look,engine}=ctx.s
  const legacy=[look.outer,look.bottom].filter(type=>type&&type!=='custom'&&type!=='none')
  if(look.skirt&&(!look.bottom||look.bottom==='none'))legacy.push('skirt')
  for(const piece of [...items,...legacy.map(type=>({type}))]){
    const support=garmentSupport(ctx.runtime?.root,ctx.model,piece,engine)
    if(support.status!=='available')area.append(info((piece.name||piece.type)+' · '+support.reason))
  }
  if(item){
    const key=item.regions[item.region]?item.region:'whole'
    const sections=[]
    if(item.pattern||key==='whole'&&item.type==='projectGarment'||key==='bodice'&&!templates[item.type].draped||
      key==='body'&&templates[item.type].fitted||Object.keys(item.regions[key].fit).length)sections.push('Fit')
    sections.push('Material')
    if(supportsContact(item,key))sections.push('Contact')
    const eligible=damageRegions(item)
    if(eligible.includes(key))sections.push('Damage')
    const active=sections.includes(ui.section)?ui.section:sections[0]
    const controls=garmentHeader(ctx,item,key)
    if(sections.length>1)controls.append(choose('Garment properties',sections,active,v=>{
      ui.section=v
      ctx.panel(true)
    }))
    const test=eligible.length?damageControls(ctx,item,active):null
    if(test)controls.append(test.root)
    const metal=templates[item.type].surface==='jewelry'
    const reset=metal?div('garment-inspection',button('Reset jewelry',()=>replaceSettings(ctx,item,w=>{
      resetRegion(selectedGarment(w),'whole')
    }),'RotateCcw','link')):inspection(ctx,item,key,test)
    area.append(controls,...garmentFields(ctx,item,key,active),reset)
  }
  const base=section(ctx,'Imported meshes & fabric',[legacyPanel],false,null,'garment')
  base.classList.add('garment-legacy')
  area.append(base)
  return area
}
