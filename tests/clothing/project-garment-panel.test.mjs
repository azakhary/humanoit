import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {addGarment,createWardrobe} from '../../src/clothing/wardrobe.js'
import {templateOptions} from './project-geometry-fixture.mjs'

// Stand in for styles and the data of the private character pack. The
// outfit list also gets an in-memory store and thumbnail.
const stubs={
  '.css':'',
  '/src/epic/tables.js':'export default {textiles:[]}',
  '/src/posing/solver-data.js':'export const drivers=[],twists=[],count=0,rows=0,columns=0,basis=[],packed=[],predictor=[]',
  'stub:storage':`export const listOutfits=async scope=>globalThis.outfits.list(scope)
export const saveOutfit=async(...args)=>globalThis.outfits.save(...args)
export const removeOutfit=async(...args)=>globalThis.outfits.remove?.(...args)
export const checkOutfit=()=>{}
export const bundle=async()=>new Uint8Array(1)
export const readProject=async bytes=>globalThis.outfits.read(bytes)`,
  'stub:models':'export const project=()=>({})',
  // No Projects folder unless a test sets one.
  'stub:catalog':`export const projectStore={get library(){return globalThis.disk},
authorize:()=>globalThis.disk.authorize()}`,
  'stub:photo':'export const thumbnail=()=>"thumb"'
}
registerHooks({
  resolve(specifier,context,next){
    if(/\/(clothing\/library|platform\/outfit-library)\.js$/.test(context.parentURL??'')){
      if(specifier.endsWith('/storage.js'))return {shortCircuit:true,url:'stub:storage'}
      if(specifier.endsWith('/photo.js'))return {shortCircuit:true,url:'stub:photo'}
      if(specifier.endsWith('/models.js'))return {shortCircuit:true,url:'stub:models'}
      if(specifier.endsWith('/project-catalog.js'))return {shortCircuit:true,url:'stub:catalog'}
    }
    return next(specifier,context)
  },
  load(url,ctx,next){
    const stub=Object.keys(stubs).find(end=>url.endsWith(end))
    return stub===undefined?next(url,ctx):{shortCircuit:true,format:'module',source:stubs[stub]}
  }
})

// Off unless a test needs it. The panel polls diagnostics while connected.
let connected=false
class Element{
  children=[];dataset={};attrs={};style={}
  get isConnected(){return connected}
  classList={add(){},toggle(){}}
  addEventListener(){}
  adopt(nodes){
    for(const node of nodes)if(node instanceof Element)node.parent=this
    return nodes
  }
  append(...nodes){this.children.push(...this.adopt(nodes))}
  prepend(...nodes){this.children.unshift(...this.adopt(nodes))}
  appendChild(node){this.append(node)}
  replaceChildren(...nodes){this.children=this.adopt(nodes)}
  remove(){this.parent.children=this.parent.children.filter(node=>node!==this)}
  replaceWith(node){
    const list=this.parent.children
    list[list.indexOf(this)]=this.parent.adopt([node])[0]
  }
  add(option){this.append(option)}
  setAttribute(key,value){this.attrs[key]=value}
  getAttribute(key){return this.attrs[key]}
  removeAttribute(key){delete this.attrs[key]}
  querySelector(selector){
    if(selector==='img')return this.children.find(c=>c.getAttribute?.('src')!=null)
    return this
  }
  select(){}
  focus(){}
  get childElementCount(){return this.children.length}
  get textContent(){return this.children.map(c=>c.textContent??c).join('')}
  set textContent(text){this.children=[text]}
  find(label){
    if(this.attrs['aria-label']===label)return this
    return this.children.map(c=>c.find?.(label)).find(Boolean)
  }
  button(text){
    if(this.type==='button'&&this.textContent===text)return this
    return this.children.map(c=>c.button?.(text)).find(Boolean)
  }
}
function fakeDocument(t){
  const el=()=>new Element()
  globalThis.document={createElement:el,createElementNS:el}
  globalThis.Option=class{constructor(label,value){this.textContent=label;this.value=value}}
  globalThis.outfits={list:()=>[],save(){}}
  t.after(()=>{
    delete globalThis.document;delete globalThis.Option;delete globalThis.outfits;delete globalThis.window
    delete globalThis.disk;delete globalThis.requestAnimationFrame
    connected=false
  })
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0))

// The editor writes in place and repaints the watched fields.
function editor(state={look:{}}){
  const watchers=[],edits=[],shown=[]
  const ctx={s:state,open:new Map(),shown,edits,
    watch(fn){watchers.push(fn);fn()},
    refresh(){for(const fn of watchers)fn()},
    edit(write,...options){
      edits.push(options)
      write(ctx.s)
      ctx.refresh()
    },
    clothing:{section:'Fit',showOutfit(){},prepareCard:card=>card,showWorn:id=>shown.push([id,edits.length])}}
  return ctx
}

test('a Library click wears without a redraw and a repeat makes no edit',async()=>{
  const {wearCard,cardPreview}=await import('../../src/clothing/panel.js')
  const {garmentPresets}=await import('../../src/clothing/atelier.js')
  const ctx=editor()
  const hoodie=garmentPresets.find(p=>p.id==='hoodie')
  wearCard(ctx,hoodie)
  const [item]=ctx.s.wardrobe.items
  wearCard(ctx,hoodie)
  assert.deepEqual(ctx.edits,[[]])
  assert.deepEqual(ctx.shown,[[item.id,1],[item.id,1]])
  assert.equal(ctx.s.wardrobe.items.length,1)
  for(const change of [()=>item.visible=false,()=>ctx.s.look.clothing=false,()=>ctx.s.look.shade='clay']){
    change()
    const count=ctx.edits.length
    wearCard(ctx,hoodie)
    assert.deepEqual([ctx.edits.length,ctx.s.look.clothing,ctx.s.look.shade,item.visible],[count+1,true,'studio',true])
  }
  assert.equal(ctx.s.wardrobe.items.length,1)

  item.visible=false
  const before=structuredClone(ctx.s)
  assert.equal(cardPreview(ctx,'hoodie').items[0].visible,true)
  assert.deepEqual(ctx.s,before)

  const jewel=garmentPresets.find(p=>p.accessory)
  wearCard(ctx,jewel)
  wearCard(ctx,jewel)
  assert.equal(ctx.s.wardrobe.items.length,3)
  assert.equal(ctx.shown.at(-1)[0],ctx.s.wardrobe.selected)
  // A community package chooses its own ids.
  wearCard(ctx,hoodie)
  wearCard(ctx,{...jewel,id:'hoodie'})
  assert.equal(ctx.s.wardrobe.items.length,4)
})

test('an edit which the editor refuses or rolls back selects nothing',async()=>{
  const {wearCard}=await import('../../src/clothing/panel.js')
  const {garmentPresets}=await import('../../src/clothing/atelier.js')
  const hoodie=garmentPresets.find(p=>p.id==='hoodie')
  const ctx=editor()
  // Busy editor.
  ctx.edit=()=>{}
  wearCard(ctx,hoodie)
  // Rig lock or failed draw.
  ctx.edit=write=>{write(ctx.s);ctx.s=structuredClone(ctx.s)}
  wearCard(ctx,hoodie)
  assert.deepEqual(ctx.shown,[])
})

test('Add all stays in the Library and New pattern still opens Outfit',async t=>{
  fakeDocument(t)
  const {garmentLibrary}=await import('../../src/clothing/panel.js')
  const ctx=editor()
  let opened=0
  ctx.clothing.showOutfit=()=>opened++
  const page=garmentLibrary(ctx)
  page.button('Add all four').onclick()
  assert.equal(ctx.s.wardrobe.items.length,4)
  assert.deepEqual(ctx.edits,[[]])
  assert.deepEqual(ctx.shown,[[ctx.s.wardrobe.selected,1]])
  assert.equal(opened,0)
  page.button('New pattern').onclick()
  assert.equal(opened,1)
  assert.equal(ctx.edits.at(-1)[1].panel,true)
})

test('a rebuilt Library keeps queued jewelry and sets busy until each is added once',async t=>{
  fakeDocument(t)
  const {garmentLibrary}=await import('../../src/clothing/panel.js')
  const {prepareLibrary}=await import('../../src/clothing/library-prepare.js')
  const {garmentPresets}=await import('../../src/clothing/atelier.js')
  const ctx=editor()
  Object.assign(ctx,{tab:'Clothing',sub:'Library',pending:{},runtime:{root:{}},
    model:{tapes:{waist:{samples:[0],cm:60}}},error:e=>{throw e}})
  const library=prepareLibrary(ctx)
  t.after(library.clear)
  ctx.clothing.prepareCard=library.connect
  const jewel=garmentPresets.find(p=>p.accessory)
  const choices=page=>[page.find('Add '+jewel.name),page.button('Add all four')]
  const [piece,all]=choices(garmentLibrary(ctx))
  const work=piece.onclick()
  all.onclick()
  const rebuilt=choices(garmentLibrary(ctx))
  for(const pick of rebuilt){
    assert.equal(pick.getAttribute('aria-busy'),'true')
    pick.onclick()
  }
  ctx.pending=null
  await work
  assert.equal(ctx.s.wardrobe.items.length,5)
  assert.equal(ctx.edits.length,2)
  for(const pick of rebuilt)assert.equal(pick.getAttribute('aria-busy'),undefined)
  rebuilt[0].onclick()
  assert.equal(ctx.s.wardrobe.items.length,6)
})

test('Add block to pattern follows the selection without a redraw',async t=>{
  fakeDocument(t)
  const {clothingPanel}=await import('../../src/clothing/panel.js')
  const ctx=editor({wardrobe:undefined,look:{shade:'studio'}})
  const block=clothingPanel(ctx,null).button('Add block to pattern')
  assert.equal(block.hidden,true)
  ctx.s.wardrobe=createWardrobe()
  addGarment(ctx.s.wardrobe,'custom')
  ctx.refresh()
  assert.equal(block.hidden,false)
})

test('Save outfit is enabled by the first piece and saves what is worn at submit',async t=>{
  fakeDocument(t)
  const {outfitLibrary}=await import('../../src/clothing/library.js')
  const saved=[]
  globalThis.outfits.save=wardrobe=>{saved.push(wardrobe);return {id:'a',name:'A',previous:[]}}
  const ctx=editor()
  const main=new Element()
  Object.assign(ctx,{modal:()=>({dialog:new Element(),main,close(){}}),notify(){},error:e=>{throw e}})
  Object.assign(ctx.clothing,{committed:fn=>fn(),hasDraft:()=>false})
  const save=outfitLibrary(ctx).button('Save outfit to library')
  assert.equal(save.disabled,true)
  const wardrobe=createWardrobe()
  addGarment(wardrobe,'custom',{name:'First'})
  ctx.s.wardrobe=wardrobe
  ctx.refresh()
  assert.equal(save.disabled,false)
  save.onclick()
  assert.equal(main.find('Outfit name').value,'First')
  const later=ctx.s.wardrobe=createWardrobe()
  addGarment(later,'custom',{name:'Second'})
  await main.button('Save outfit').onclick()
  assert.deepEqual(saved,[later])
})

test('a held Enter saves one outfit and does not press Save outfit again',async t=>{
  fakeDocument(t)
  const {saveOutfitButton}=await import('../../src/clothing/library.js')
  let saves=0
  globalThis.outfits.save=()=>{
    saves++
    return row('a')
  }
  const ctx=editor({wardrobe:createWardrobe(),look:{}})
  addGarment(ctx.s.wardrobe,'custom')
  const main=new Element()
  Object.assign(ctx,{modal:()=>({dialog:new Element(),main,close(){}}),notify(){},error:e=>{throw e}})
  Object.assign(ctx.clothing,{committed:fn=>fn(),hasDraft:()=>false})
  const save=saveOutfitButton(ctx)
  save.onclick()
  const submit=main.button('Save outfit')
  submit.click=()=>submit.onclick()
  const enter=(target,repeat)=>{
    let prevented=false
    target.onkeydown({key:'Enter',repeat,preventDefault:()=>prevented=true})
    return prevented
  }
  const name=main.find('Outfit name')
  assert.equal(enter(name,true),true)
  assert.equal(saves,0)
  assert.equal(enter(name,false),true)
  await tick()
  assert.equal(saves,1)
  assert.equal(enter(save,true),true)
  assert.equal(enter(save,false),false)
})

test('Outfit saves what is worn to the library from under the layers',async t=>{
  fakeDocument(t)
  const {clothingPanel}=await import('../../src/clothing/panel.js')
  const saved=[]
  globalThis.outfits.save=(...args)=>{saved.push(args);return {...row('a'),name:'Friday'}}
  const ctx=editor({wardrobe:undefined,look:{shade:'studio'}})
  const main=new Element(),notes=[]
  Object.assign(ctx,{modal:()=>({dialog:new Element(),main,close(){}}),notify:note=>notes.push(note),error:e=>{throw e}})
  Object.assign(ctx.clothing,{committed:fn=>fn(),hasDraft:()=>false})
  assert.equal(clothingPanel(ctx,null).button('Save outfit to library'),undefined)

  const wear=()=>{
    const wardrobe=createWardrobe()
    addGarment(wardrobe,'projectGarment',templateOptions('projectGarment'))
    return ctx.s.wardrobe=wardrobe
  }
  wear()
  const page=clothingPanel(ctx,null)
  const save=page.button('Save outfit to library')
  assert.equal(save.disabled,false)
  save.onclick()
  const later=wear()
  main.find('Outfit name').value='Friday'
  await main.button('Save outfit').onclick()
  assert.deepEqual(saved,[[later,'thumb',null,'Friday']])
  assert.deepEqual(notes,['Saved Friday for all projects in this browser.'])
  assert.deepEqual(titles(page),[])

  for(const [hide,show] of [
    [()=>ctx.s.look.clothing=false,()=>delete ctx.s.look.clothing],
    [()=>later.items[0].visible=false,()=>later.items[0].visible=true]
  ]){
    hide()
    ctx.refresh()
    assert.equal(save.disabled,true)
    assert.equal(clothingPanel(ctx,null).button('Save outfit to library').disabled,true)
    show()
    ctx.refresh()
    assert.equal(save.disabled,false)
  }
})

test('Recent outfits takes in what was just worn and keeps the other tiles',async t=>{
  fakeDocument(t)
  const {outfitLibrary,switchTop}=await import('../../src/clothing/library.js')
  const row=(id,previous=[])=>({id,name:id,thumb:'',data:{},previous})
  let rows=[row('old'),row('kept')]
  globalThis.outfits={
    list:scope=>scope?rows:[],
    save:()=>{rows=[row('new',['old']),row('kept')]}
  }
  connected=true
  const wardrobe=createWardrobe()
  addGarment(wardrobe,'custom')
  const ctx=editor({wardrobe,look:{},hairHistoryId:'project'})
  Object.assign(ctx,{error:e=>{throw e},notify(label){throw Error(label)}})
  ctx.clothing.committed=fn=>fn()
  // Changing the top needs no page.
  ctx.edit=()=>{}
  switchTop(ctx,'top')
  await tick()
  rows=[row('old'),row('kept')]
  const page=outfitLibrary(ctx)
  await tick()
  const tiles=()=>['old','new','kept'].map(id=>page.find('Wear outfit · '+id))
  const [,,kept]=tiles()
  switchTop(ctx,'top')
  await tick()
  const after=tiles()
  assert.equal(after[0],undefined)
  assert.ok(after[1])
  assert.equal(after[2],kept)
  ctx.clothing.recentChanged('project')
  await tick()
  assert.deepEqual(tiles(),after)
  assert.equal(page.textContent.split('newkept').length,2)
})

const row=(id,previous=[])=>({id,name:id,thumb:'',data:{},previous})
const wornTiles=node=>node.getAttribute?.('aria-label')?.startsWith('Wear outfit · ')?
  [node]:(node.children??[]).flatMap(wornTiles)
const titles=page=>wornTiles(page).map(node=>node.getAttribute('aria-label').slice('Wear outfit · '.length))
async function outfitPage(t,list,state={look:{},hairHistoryId:'project'}){
  fakeDocument(t)
  const {outfitLibrary}=await import('../../src/clothing/library.js')
  globalThis.outfits.list=list
  globalThis.window={confirm:()=>true}
  connected=true
  const ctx=editor(state)
  ctx.error=e=>{throw e}
  const page=outfitLibrary(ctx)
  await tick()
  // The Recent outfits section is the last on the page.
  return {ctx,page,history:page.children.at(-1)}
}

test('Recent outfits drops what storage dropped and keeps the other tiles in place',async t=>{
  let rows=[row('b'),row('a')]
  const {ctx,page,history}=await outfitPage(t,scope=>scope?rows:[])
  assert.deepEqual(titles(page),['b','a'])
  const show=async ids=>{
    rows=ids.map(id=>row(id))
    ctx.clothing.recentChanged('project')
    await tick()
  }
  await show(['f','e','d','c','b','a'])
  assert.deepEqual(titles(page),['b','a','f','e','d','c'])
  const before=wornTiles(page)
  // Storage keeps six rows. The new one takes the place of the evicted one.
  await show(['g','b','a','f','d','c'])
  assert.deepEqual(titles(page),['b','a','f','g','d','c'])
  wornTiles(page).forEach((node,i)=>{if(i!==3)assert.equal(node,before[i])})
  assert.equal(history.hidden,false)
  // An evicted outfit worn again gets a tile again.
  await show(['e','g','b','a','f','d'])
  assert.deepEqual(titles(page),['b','a','f','g','d','e'])
  await show([])
  assert.deepEqual(titles(page),[])
  assert.equal(history.hidden,true)
})

test('a late answer does not bring back a removed recent outfit',async t=>{
  const answers=[]
  const {ctx,page,history}=await outfitPage(t,scope=>scope?new Promise(resolve=>answers.push(resolve)):[])
  const answer=async(n,...ids)=>{
    answers[n](ids.map(id=>row(id)))
    await tick()
  }
  await answer(0,'a','b')
  ctx.clothing.recentChanged('project')
  ctx.clothing.recentChanged('project')
  await answer(2,'c','b')
  await answer(1,'b','a')
  assert.deepEqual(titles(page),['c','b'])
  // Asked before the trash button and answered after it.
  ctx.clothing.recentChanged('project')
  await page.find('Remove b from recent outfits').onclick()
  await answer(4,'c')
  await answer(3,'c','b')
  assert.deepEqual(titles(page),['c'])
  await page.find('Remove c from recent outfits').onclick()
  await answer(5)
  assert.equal(history.hidden,true)
})

test('a refreshed recent outfit keeps its tile but wears the latest hidden bake',async t=>{
  const data=createWardrobe()
  const hidden=addGarment(data,'sweater',{visible:false})
  addGarment(data,'hoodie')
  let latest={...row('same'),data}
  const {ctx,page}=await outfitPage(t,scope=>scope?[latest]:[])
  Object.assign(ctx.clothing,{confirmReplace:()=>true,clearTests:()=>()=>{}})
  const pick=page.find('Wear outfit · same')
  const drape={version:1,key:'a'.repeat(24),rotations:[0,0,0,1],offsets:'AAAAAAAA'}
  latest={...row('same',['older']),data:structuredClone(data),thumb:'updated'}
  latest.data.items.find(item=>item.id===hidden.id).drape=drape
  ctx.clothing.recentChanged('project')
  await tick()
  assert.equal(page.find('Wear outfit · same'),pick)
  assert.equal(pick.querySelector('img').src,'updated')
  pick.onclick()
  assert.deepEqual(ctx.s.wardrobe.items.find(item=>item.id===hidden.id).drape,drape)
  let removed
  globalThis.outfits.remove=row=>{removed=row}
  await page.find('Remove same from recent outfits').onclick()
  assert.deepEqual(removed.previous,['older'])
})

test('Recent outfits follows the history id of the project',async t=>{
  const removed=[]
  const rows={one:[row('a')],two:[row('a'),row('b')]}
  const {ctx,page}=await outfitPage(t,scope=>scope?rows[scope]:[row('saved')],{look:{}})
  globalThis.outfits.remove=({id},scope)=>{
    removed.push([id,scope])
    if(scope)rows[scope]=rows[scope].filter(entry=>entry.id!==id)
  }
  assert.deepEqual(titles(page),['saved'])
  const change=async id=>{
    ctx.s.hairHistoryId=id
    ctx.clothing.recentChanged(id)
    await tick()
  }
  await change('one')
  assert.deepEqual(titles(page),['saved','a'])
  // Saving under a new name changes the id without a redraw.
  await change('two')
  assert.deepEqual(titles(page),['saved','a','b'])
  await page.find('Remove a from recent outfits').onclick()
  await tick()
  assert.deepEqual(titles(page),['saved','b'])
  await page.find('Remove saved from library').onclick()
  assert.deepEqual(removed,[['a','two'],['saved',null]])
  assert.deepEqual(titles(page),['b'])
})

test('an outfit tile and an After Hours card wear in place',async t=>{
  const data=createWardrobe()
  addGarment(data,'custom',{name:'Look'})
  fakeDocument(t)
  const {featuredLooks,outfitLibrary}=await import('../../src/clothing/library.js')
  globalThis.outfits.list=()=>[{...row('look'),data}]
  const ctx=editor()
  const prepared=new Map()
  let confirmed=false
  Object.assign(ctx,{runtime:{root:{}},draw(){},repaint(){},error:e=>{throw e}})
  Object.assign(ctx.clothing,{confirmReplace:()=>confirmed,clearTests:()=>()=>{},
    prepareCard(card,recipe){
      prepared.set(card,recipe)
      return card
    }})
  connected=true
  const saved=outfitLibrary(ctx)
  await tick()
  const tile=saved.find('Wear outfit · look')
  const night=featuredLooks(ctx).find('Wear outfit · Midnight')
  assert.equal(prepared.get(tile),undefined)
  assert.equal(typeof prepared.get(night),'function')
  const edit=ctx.edit
  for(const pick of [tile,night]){
    assert.ok(prepared.has(pick))
    ctx.edit=edit
    ctx.edits.length=ctx.shown.length=0
    confirmed=false
    pick.onclick()
    assert.deepEqual([ctx.edits,ctx.shown],[[],[]])
    confirmed=true
    pick.onclick()
    assert.deepEqual(ctx.edits,[[]])
    assert.deepEqual(ctx.shown,[[ctx.s.wardrobe.selected,1]])
    // Rig lock or failed draw.
    ctx.edit=write=>{write(ctx.s);ctx.s=structuredClone(ctx.s)}
    pick.onclick()
    assert.equal(ctx.shown.length,1)
  }
})

test('only enabled Library cards are connected, fitted pieces with a recipe',async t=>{
  fakeDocument(t)
  const {garmentLibrary}=await import('../../src/clothing/panel.js')
  const {garmentPresets}=await import('../../src/clothing/atelier.js')
  const ctx=editor()
  // A body without head landmarks leaves some cards disabled.
  ctx.runtime={root:{}}
  ctx.model={tapes:{waist:{samples:[0],cm:60},hips:{cm:90}}}
  const prepared=new Map()
  ctx.clothing.prepareCard=(card,recipe)=>{
    prepared.set(card,recipe)
    return card
  }
  const page=garmentLibrary(ctx)
  const seen=new Set()
  for(const preset of garmentPresets){
    const pick=page.find('Add '+preset.name)
    const kind=pick.disabled?'disabled':preset.accessory?'jewelry':preset.sewn?'sewn':preset.slot?'fitted':'plain'
    seen.add(kind)
    assert.equal(prepared.has(pick),!pick.disabled,preset.name)
    assert.equal(typeof prepared.get(pick),kind==='fitted'?'function':'undefined',preset.name)
  }
  for(const kind of ['disabled','jewelry','sewn','fitted'])assert.ok(seen.has(kind),kind)
  const all=page.button('Add all four')
  assert.ok(prepared.has(all))
  assert.equal(prepared.get(all),undefined)
})

test('the workspace selects what was worn and drops waiting cards on leaving',async t=>{
  fakeDocument(t)
  const {clothingWorkspace}=await import('../../src/clothing/workspace.js')
  const wardrobe=createWardrobe()
  const first=addGarment(wardrobe,'custom'),second=addGarment(wardrobe,'custom')
  first.region='missing'
  const inspected=[]
  let refreshed=0,applied=0
  const ctx={s:{wardrobe,look:{}},tab:'Clothing',sub:'Library',pending:{},keepClothingLibraryOpen:true,
    inspector:{select:(...args)=>inspected.push(args)},refresh:()=>refreshed++}
  const ui=clothingWorkspace(ctx)
  wardrobe.selected=second.id
  ui.showWorn(first.id)
  assert.deepEqual([wardrobe.selected,first.region,refreshed,ctx.sub],[first.id,'whole',1,'Library'])
  assert.deepEqual(inspected[0][1],{reveal:false})
  ui.showWorn('gone')
  assert.equal(refreshed,1)

  const button=new Element()
  button.onclick=()=>applied++
  const card=ui.prepareCard(button)
  const work=card.onclick()
  assert.equal(card.getAttribute('aria-busy'),'true')
  ctx.sub='Outfit'
  ui.sync()
  assert.equal(card.getAttribute('aria-busy'),undefined)
  ctx.sub='Library'
  ctx.pending=null
  await work
  assert.equal(applied,0)

  // Selecting a worn piece syncs the workspace, which drops the waiting cards.
  ctx.pending={}
  const next=card.onclick()
  ctx.sub='Outfit'
  ui.showWorn(second.id)
  assert.equal(card.getAttribute('aria-busy'),undefined)
  await next
})

test('the default opens Outfit only when the last queued item is applied',async t=>{
  fakeDocument(t)
  const {clothingWorkspace}=await import('../../src/clothing/workspace.js')
  const wardrobe=createWardrobe()
  const first=addGarment(wardrobe,'custom'),second=addGarment(wardrobe,'custom')
  const events=[]
  const ctx={s:{wardrobe,look:{}},tab:'Clothing',sub:'Library',tabs:{},pending:{},
    inspector:{select(){}},refresh(){},panel(){events.push('panel')},error:assert.fail}
  const ui=clothingWorkspace(ctx)
  const wear=item=>{
    const button=new Element()
    button.onclick=()=>{ui.showWorn(item.id);events.push(ctx.sub)}
    return ui.prepareCard(button).onclick()
  }
  const waiting=wear(first)
  wear(second)
  ctx.pending=null
  await waiting
  assert.deepEqual(events,['Library','panel','Outfit'])
  assert.equal(wardrobe.selected,second.id)
  assert.equal(ctx.tabs.Clothing,'Outfit')
  ctx.sub='Library'
  await wear(first)
  assert.equal(ctx.sub,'Outfit')
  assert.equal(wardrobe.selected,first.id)
})

// A Projects folder with outfits of these names.
function diskFolder(state,names=[]){
  const picture='data:image/jpeg;base64,AAAA'
  const disk={outfits:{state,folder:'f'},reads:[],lists:0,
    async list(){
      this.lists++
      return names.map((name,i)=>({id:name,name,updated:names.length-i,identity:{version:1,thumb:picture}}))
    },
    async read(kind,id){
      this.reads.push(id)
      await this.gate
      return new TextEncoder().encode(id)
    },
    async authorize(){this.outfits={state:'ready',folder:'f'}}}
  return globalThis.disk=disk
}
const shows=(node,text)=>!node.hidden&&(node.textContent===text||!!node.children?.some(child=>shows(child,text)))
const blocked='Companion does not open saved outfits yet. New outfits stay in this browser.'
const settle=async()=>{for(let i=0;i<20;i++)await tick()}

test('outfit tiles name their place, and Companion and a locked folder say why',async t=>{
  const list=scope=>scope?[]:[row('Local')]
  const tiles=page=>wornTiles(page).map(tile=>tile.textContent)
  const open=async()=>{
    const {page}=await outfitPage(t,list)
    return page
  }
  diskFolder('ready',['Disk'])
  let page=await open()
  assert.deepEqual(tiles(page),['DiskProjects folder','LocalThis browser'])
  assert.ok(!shows(page,blocked))
  assert.ok(!shows(page,'Retry'))

  const companion=diskFolder('browser',['Disk'])
  page=await open()
  assert.deepEqual(tiles(page),['LocalThis browser'])
  assert.equal(companion.lists,0)
  assert.ok(shows(page,blocked))

  diskFolder('locked',['Disk'])
  page=await open()
  assert.deepEqual(tiles(page),['LocalThis browser'])
  assert.ok(shows(page,'Allow access to the Projects folder to see the outfits saved there.'))
  assert.ok(shows(page,'Retry'))
  await page.button('Retry').onclick()
  await settle()
  assert.deepEqual(tiles(page),['DiskProjects folder','LocalThis browser'])
  assert.ok(!shows(page,'Retry'))
})

async function queuedPage(t){
  fakeDocument(t)
  globalThis.requestAnimationFrame=run=>setTimeout(run,0)
  const {outfitLibrary}=await import('../../src/clothing/library.js')
  const {prepareLibrary}=await import('../../src/clothing/library-prepare.js')
  const disk=diskFolder('ready',['A','B'])
  globalThis.outfits.read=bytes=>{
    const wardrobe=createWardrobe()
    addGarment(wardrobe,'custom',{name:new TextDecoder().decode(bytes)})
    return {wardrobe}
  }
  connected=true
  const ctx=editor(),worn=[],errors=[]
  Object.assign(ctx,{tab:'Clothing',sub:'Library',error:e=>errors.push(e.message),draw(){},repaint(){}})
  Object.assign(ctx.clothing,{confirmReplace:()=>true,clearTests:()=>()=>{},
    prepareCard:prepareLibrary(ctx).connect})
  const edit=ctx.edit
  ctx.edit=write=>{
    edit(write)
    worn.push(ctx.s.wardrobe.items[0].name)
  }
  const page=outfitLibrary(ctx)
  await settle()
  const [a,b]=['A','B'].map(name=>page.find('Wear outfit · '+name))
  return {ctx,disk,worn,errors,a,b}
}

test('a folder outfit is read on a click only, once, and worn in click order',async t=>{
  const {disk,worn,a,b}=await queuedPage(t)
  // Hovering and focus load nothing.
  assert.deepEqual([a.onpointerenter,a.onfocus,disk.reads],[undefined,undefined,[]])
  a.onclick()
  b.onclick()
  a.onclick()
  await settle()
  assert.deepEqual(disk.reads,['A','B'])
  assert.deepEqual(worn,['A','B'])
  assert.equal(a.getAttribute('aria-busy'),undefined)
})

test('leaving Library or a failed read wears no outfit',async t=>{
  const {ctx,disk,worn,errors,a,b}=await queuedPage(t)
  let open
  disk.gate=new Promise(resolve=>{open=resolve})
  a.onclick()
  b.onclick()
  await settle()
  ctx.sub='Outfit'
  open()
  await settle()
  assert.deepEqual([disk.reads,worn,ctx.s.wardrobe],[['A'],[],undefined])

  ctx.sub='Library'
  disk.gate=undefined
  disk.read=async()=>{throw Object.assign(Error('This outfit preset is gone.'),{status:404})}
  a.onclick()
  await settle()
  assert.deepEqual([worn,errors,ctx.edits],[[],['This outfit is gone.'],[]])
  assert.equal(a.getAttribute('aria-busy'),undefined)
})

test('the save dialog stays open while an outfit is saved to the folder',async t=>{
  fakeDocument(t)
  const {saveOutfitButton}=await import('../../src/clothing/library.js')
  const disk=diskFolder('ready')
  let answer
  disk.create=()=>new Promise((resolve,reject)=>{answer={resolve,reject}})
  globalThis.outfits.save=()=>assert.fail('saved to the browser')
  const wardrobe=createWardrobe()
  addGarment(wardrobe,'custom',{name:'Friday'})
  const ctx=editor({wardrobe,look:{}}),notes=[]
  let closed=0,dialog,main
  Object.assign(ctx,{notify:note=>notes.push(note),modal:()=>({
    dialog:dialog=Object.assign(new Element(),{open:true}),main:main=new Element(),close:()=>closed++})})
  Object.assign(ctx.clothing,{committed:fn=>fn(),hasDraft:()=>false})
  const save=saveOutfitButton(ctx)
  for(const fails of [true,false]){
    save.onclick()
    assert.ok(shows(main,'Saved in the Projects folder for every browser that uses it.'))
    const submit=main.button('Save outfit')
    const done=submit.onclick()
    await settle()
    assert.deepEqual([dialog.getAttribute('aria-busy'),submit.disabled,main.button('Cancel').disabled,dialog.disabled],
      ['true',true,true,true])
    let stopped=false
    dialog.oncancel({preventDefault(){stopped=true}})
    assert.ok(stopped)
    if(fails)answer.reject(Object.assign(Error('This preset is busy.'),{status:409}))
    else answer.resolve()
    await done
    if(fails){
      assert.deepEqual([closed,notes,dialog.getAttribute('aria-busy'),submit.disabled],[0,[],'false',false])
      assert.ok(shows(main,'This outfit is busy.'))
    }
  }
  assert.deepEqual([closed,notes],[1,['Saved Friday to the Projects folder.']])

  globalThis.disk={outfits:{state:'browser'}}
  save.onclick()
  assert.ok(shows(main,blocked))
})

test('a failed save is shown where the user can see it, and the list is asked again',async t=>{
  fakeDocument(t)
  const {saveOutfitButton}=await import('../../src/clothing/library.js')
  let answer
  globalThis.outfits.save=()=>new Promise((resolve,reject)=>{answer={resolve,reject}})
  const wardrobe=createWardrobe()
  addGarment(wardrobe,'custom',{name:'Friday'})
  const ctx=editor({wardrobe,look:{}}),notes=[],errors=[],listed=[],focused=[]
  let dialog,main
  Object.assign(ctx,{notify:note=>notes.push(note),error:e=>errors.push(e.message),modal:()=>({
    dialog:dialog=Object.assign(new Element(),{open:true}),main:main=new Element(),close:()=>dialog.open=false})})
  Object.assign(ctx.clothing,{committed:fn=>fn(),hasDraft:()=>false})
  const save=saveOutfitButton(ctx,row=>listed.push(row))
  const submit=()=>{
    save.onclick()
    const name=main.find('Outfit name')
    name.focus=()=>focused.push(!name.disabled)
    return main.button('Save outfit').onclick()
  }

  let done=submit()
  answer.reject(Error('Lost.'))
  await done
  assert.ok(shows(main,'Lost.'))
  assert.deepEqual([errors,listed,focused],[[],[undefined],[true]])

  // A second Escape closes the dialog of a running save.
  done=submit()
  dialog.open=false
  answer.reject(Error('Lost again.'))
  await done
  assert.ok(!shows(main,'Lost again.'))
  assert.deepEqual([errors,listed.length],[['Lost again.'],2])

  done=submit()
  dialog.open=false
  answer.resolve(row('a'))
  await done
  assert.deepEqual([notes,listed.length],[['Saved a for all projects in this browser.'],3])
})

test('a list read before a delete, or answered late, does not replace a newer one',async t=>{
  const answers=[]
  const {page}=await outfitPage(t,scope=>scope?[]:new Promise(resolve=>answers.push(resolve)),{look:{}})
  const answer=async(n,...ids)=>{
    answers[n](ids.map(id=>row(id)))
    await tick()
  }
  await answer(0,'a','b')
  page.button('Retry').onclick()
  page.button('Retry').onclick()
  await answer(2,'c','a','b')
  await answer(1,'a','b')
  assert.deepEqual(titles(page),['c','a','b'])
  // Asked before the trash button and answered after it.
  page.button('Retry').onclick()
  await page.find('Remove a from library').onclick()
  await answer(3,'c','a','b')
  assert.deepEqual(titles(page),['c','b'])
  await answer(4,'c','b')
  assert.deepEqual(titles(page),['c','b'])
})

test('the question before a delete names the place when there is a folder',async t=>{
  const asked=[]
  const {page}=await outfitPage(t,scope=>scope?[row('Recent')]:[row('Local')])
  globalThis.window.confirm=text=>{asked.push(text);return false}
  const ask=(page,name,from)=>page.find('Remove '+name+' from '+from).onclick()
  await ask(page,'Local','library')
  diskFolder('ready',['Disk'])
  const {page:folder}=await outfitPage(t,scope=>scope?[row('Recent')]:[row('Local')])
  globalThis.window.confirm=text=>{asked.push(text);return false}
  for(const [name,from] of [['Disk','library'],['Local','library'],['Recent','recent outfits']])
    await ask(folder,name,from)
  assert.deepEqual(asked,[
    'Remove “Local” from the library? Saved projects keep their copies.',
    'Remove “Disk” from the Projects folder? Saved projects keep their copies.',
    'Remove “Local” from this browser? Saved projects keep their copies.',
    'Remove “Recent” from recent outfits? Saved projects keep their copies.'
  ])
})

test('a card prepares hidden and new layers, not shown ones',async()=>{
  const {unprepared}=await import('../../src/clothing/library-prepare.js')
  const items=[{id:'shown'},{id:'hidden'},{id:'new'}]
  assert.deepEqual(unprepared(items,[{id:'shown',visible:true},{id:'hidden',visible:false}]),items.slice(1))
  assert.deepEqual(unprepared(items),items)
})

test('the whole surface garment exposes Fit and a working Studio base selector',async t=>{
  const {clothingPanel}=await import('../../src/clothing/panel.js')
  fakeDocument(t)
  const wardrobe=createWardrobe()
  const item=addGarment(wardrobe,'projectGarment',templateOptions('projectGarment'))
  const ctx={s:{wardrobe,look:{shade:'studio'}},open:new Map(),clothing:{section:'Fit'},watch(){},
    edit(fn,phase,options){
      assert.equal(phase,'commit')
      assert.equal(options.panel,true)
      fn(ctx.s)
    }}
  const panel=clothingPanel(ctx,null)
  const tabs=panel.find('Garment properties')
  assert.ok(tabs)
  assert.equal(tabs.children.find(b=>b.dataset.id==='Fit').getAttribute('aria-pressed'),'true')
  assert.match(panel.textContent,/follows the fitted body surface/)
  const base=panel.find('Replace Studio base')
  assert.equal(base.value,'none')
  base.value='both'
  base.onchange()
  assert.equal(item.baseCoverage,'both')
  assert.equal(clothingPanel(ctx,null).find('Replace Studio base').value,'both')
  // A garment with its own skin does not follow the body surface.
  const zeros=Buffer.alloc(2*item.geometry.parts[0].positions.length/3).toString('base64')
  item.geometry={...item.geometry,version:3,skin:{version:1,joints:['pelvis'],bindJoints:[0,1,0],influences:1,
    indices:zeros,weights:zeros}}
  const skinned=clothingPanel(ctx,null)
  assert.match(skinned.textContent,/moves by its own bone weights/)
  assert.doesNotMatch(skinned.textContent,/follows the fitted body surface/)
})
