import {toggleSidebar} from './frame.ts'
import {openMenu,typing,type MenuChoice} from './controls/menu.ts'
import type {PageChoices} from './controls/page-menu.ts'
import type {Context,Section} from './types.ts'
import {all,icon} from './ui.ts'
import {views as angles} from '../studio/view.js'

const views:Record<string,string>=angles
const angleKeys={front:'1',back:'⇧1',right:'3',left:'⇧3',top:'7',bottom:'⇧7'}

const sidebarChoice=(gallery:HTMLElement):MenuChoice[]=>getComputedStyle(gallery.querySelector('.sidebar-toggle')!).display==='none'?[]:
  [[(gallery.classList.contains('icons')?'Expand':'Collapse')+' sidebar','SideBar',()=>toggleSidebar(gallery),'⌘B']]

type SectionOptions={tab?:Section,names?:string[],showPresets?():void,hide():void,gallery:HTMLElement}
export function sectionMenu(ctx:Context,{tab,names=[],showPresets,hide,gallery}:SectionOptions):MenuChoice[]{
  const list:MenuChoice[]=[]
  if(tab==='Presets')list.push(['Open Presets','Library',()=>showPresets?.()],['Save as preset','Plus',()=>ctx.save(true)],null)
  else if(tab){
    if(names.length>1)list.push({radio:tab,value:tab===ctx.tab?ctx.sub:null,options:names.map(page=>[page,page] as const),change:(page:string)=>ctx.switchTab(tab,true,page)})
    else list.push(['Open '+tab,'ChevronRight',()=>ctx.switchTab(tab,true,names[0])])
    list.push(null)
  }
  const hidden=gallery.classList.contains('collapsed')
  return [...list,[hidden?'Show tool panel':'Hide tool panel','PanelLeft',hide],...sidebarChoice(gallery)]
}

type ViewportControls=Record<'hair'|'cloth',HTMLInputElement>&Record<'settings'|'camera'|'fullscreen',HTMLButtonElement>
function viewChoices(ctx:Context,{hair,cloth,settings,camera,fullscreen}:ViewportControls):MenuChoice[]{
  const angle=Object.keys(views).find(id=>views[id]===ctx.view.name())??null
  return [
    ['Fit view','Scan',()=>ctx.focus('full'),'F'],
    ['Focus on face','ScanFace',()=>ctx.focus('head')],
    {sub:'Camera angle',ico:'Box',choices:[{radio:'Camera angle',value:angle,change:(id:string)=>ctx.view.orient(id),
      options:Object.entries(angleKeys).map(([id,key])=>[id,views[id]!,key] as const)}]},
    null,
    ...(!hair.disabled&&!hair.closest('[hidden]')?[{check:'Show hair',checked:hair.checked,change:()=>hair.click()}]:[]),
    ...(!cloth.disabled?[{check:'Show clothing',checked:cloth.checked,change:()=>cloth.click()}]:[]),
    null,
    ['Capture PNG','Camera',()=>camera.click()],
    ['Viewport settings','Settings',()=>settings.click()],
    [ctx.dom.root.classList.contains('maximized')?'Restore viewport':'Maximize viewport','Maximize',()=>fullscreen.click(),'Tab']
  ]
}

// A right drag pans the camera, so only a right click that stays put opens the menu.
export function viewportMenu(ctx:Context,host:HTMLElement,controls:()=>ViewportControls){
  let press:{x:number,y:number}|null=null
  host.addEventListener('pointerdown',e=>{
    press=e.button===2&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey?{x:e.clientX,y:e.clientY}:null
  },true)
  host.addEventListener('pointermove',e=>{
    if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>4)press=null
  },true)
  host.addEventListener('pointerup',e=>{
    if(e.button!==2||!press||ctx.loading||ctx.adding||ctx.pending||ctx.dom.finder.active)return
    const {x,y}=press
    press=null
    setTimeout(()=>openMenu({x,y,target:host},viewChoices(ctx,controls()),icon,'Viewport'))
  },true)
  host.addEventListener('contextmenu',e=>e.preventDefault())
}

const nameOf=(el:Element)=>el.getAttribute('aria-label')||el.textContent!.trim()
const press=(button:HTMLButtonElement|null|undefined,ico:Parameters<typeof icon>[0],name?:string):MenuChoice[]=>
  button&&!button.hidden?[[name??nameOf(button),ico,()=>button.click(),'',button.disabled?'off':'']]:[]

function controlChoices(target:Element):MenuChoice[]{
  const row=target.closest('.param,.sk-row,.axes,.color-row,.read-row')
  if(!row)return []
  const pin=row.querySelector<HTMLButtonElement>('button.pin')
  return [...press(row.querySelector<HTMLButtonElement>('button.reset-value'),'RotateCcw'),
    ...press(pin,pin?.getAttribute('aria-pressed')==='true'?'PinOff':'Pin',pin?.title)]
}
function foldChoices(target:Element):MenuChoice[]{
  const fields=target.closest('details')&&target.closest('.fields,.property-content,.modal-main,dialog')
  const folds=fields?all<HTMLDetailsElement>('details',fields).filter(fold=>fold.offsetParent):[]
  if(folds.length<2)return []
  const set=(open:boolean)=>()=>{for(const fold of folds)fold.open=open}
  return [['Expand all sections','ChevronDown',set(true),'',folds.every(fold=>fold.open)?'off':''],
    ['Collapse all sections','ChevronRight',set(false),'',folds.some(fold=>fold.open)?'':'off']]
}
function dialogChoices(dialog:HTMLElement):MenuChoice[]{
  return press(dialog.querySelector<HTMLButtonElement>('[aria-label^="Close"]'),'X')
}
function wizardChoices(ctx:Context,wizard:HTMLElement):MenuChoice[]{
  const control=(name:string)=>all<HTMLButtonElement>('.hw-graph-controls button',wizard).find(button=>nameOf(button)===name)
  return [...press(control('Zoom in'),'ZoomIn'),...press(control('Zoom out'),'ZoomOut'),...press(control('Fit all'),'Maximize'),null,
    ['Back to editor','X',()=>ctx.closeWizard?.()],['Settings','Settings',()=>ctx.preferences(),'⌘,']]
}
// Every place without a menu of its own.
export function pageChoices(ctx:Context,hide:()=>void):PageChoices{
  return target=>{
    const dialog=target.closest<HTMLElement>('dialog,[role=dialog]')
    if(dialog)return [...foldChoices(target),null,...dialogChoices(dialog)]
    const wizard=target.closest<HTMLElement>('.hw-root')
    if(wizard)return wizardChoices(ctx,wizard)
    if(ctx.loading)return []
    // Undo and Save would read as actions on the text.
    if(target.closest(typing))return controlChoices(target)
    if(target.closest('.topbar'))return ctx.fileChoices()
    const editor=target.closest('.tool-panel')
    const reset=editor?.querySelector<HTMLButtonElement>('.reset-tab')
    const {gallery}=ctx.dom
    return [
      ...controlChoices(target),null,
      ...foldChoices(target),null,
      ...press(reset,'RotateCcw'),
      ['Undo','Undo2',()=>ctx.travel(-1),'⌘Z',ctx.undo.length||ctx.pending?'':'off'],
      ['Redo','Redo2',()=>ctx.travel(1),'⇧⌘Z',ctx.redo.length?'':'off'],
      null,
      ...(target.closest('.gallery')?[['Hide tool panel','PanelLeft',hide] as const,...sidebarChoice(gallery)]:[]),
      ...(target.closest('.inspector')?[['Hide properties','PanelRight',()=>ctx.drawer('inspector')] as const]:[]),
      null,
      ['Save project','Save',()=>ctx.files.save(),'⌘S'],
      ['Settings','Settings',()=>ctx.preferences(),'⌘,'],
      ['Shortcuts and help','CircleHelp',()=>ctx.help(),'?']
    ]
  }
}
