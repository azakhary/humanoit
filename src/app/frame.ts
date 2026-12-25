import type {IconName} from './icons.ts'
import type {Context,Section} from './types.ts'
import {attr,button,div,h,pressed,span} from './ui.ts'
import {shortcutText} from './controls/kbd.ts'
import {propertyInspector} from './inspector.ts'
import {handle} from './nixie/panels.ts'
import {pref,setPref} from './preferences.ts'

export const tabs:[Section,IconName][]=[['Body','UserRound'],['Face','ScanFace'],['Eyes','Eye'],['Hair','Scissors'],['Hands','Hand'],['Feet','Footprints'],['Style','Palette'],['Clothing','Shirt'],['Pose','PersonStanding'],['Dynamics','Activity'],['Animation','Play']]

const groups:[string,Section[]][]=[['',['Presets']],['Character',['Body','Face','Eyes','Hair','Hands','Feet']],
  ['Appearance',['Style','Clothing']],['Movement',['Pose','Dynamics','Animation']]]
const icons=new Map<Section,IconName>([['Presets','Library'],...tabs])

// Labels sit beside the icons on wide screens. Narrow ones always show icons only.
export function toggleSidebar(gallery:HTMLElement,open=gallery.classList.contains('icons')){
  gallery.classList.toggle('icons',!open)
  setPref('sidebar',open)
  const btn=gallery.querySelector('.sidebar-toggle')
  if(!btn)return
  const name=(open?'Collapse':'Expand')+' sidebar'
  btn.lastElementChild!.textContent=name
  attr(btn,{title:name+' ('+shortcutText('⌘B')+')','aria-expanded':open})
}

export function sections(nav:HTMLElement,engine:string,select?:((tab:Section)=>void)|null,help?:()=>void){
  const entry=(tab:Section,parent:HTMLElement)=>{
    const btn=button(tab,select?()=>select(tab):null,icons.get(tab),'library-entry mode',tab)
    btn.dataset.id=tab
    btn.setAttribute('aria-label',tab)
    if(!select){
      btn.disabled=true
      pressed(btn,tab==='Body')
    }
    parent.append(btn)
  }
  const gallery=nav.closest<HTMLElement>('.gallery')!
  const foot=div('sidebar-foot',
    help&&attr(button('Help',help,'CircleHelp','sidebar-link','Shortcuts and help (?)'),{'aria-label':'Shortcuts and help'}),
    button('Collapse sidebar',()=>toggleSidebar(gallery),'SideBar','sidebar-link sidebar-toggle'))
  nav.replaceChildren(...groups.map(([name,items])=>{
    const box=div('sidebar-group',name&&span('sidebar-label',name))
    if(name)attr(box,{role:'group','aria-label':name})
    for(const tab of items)if(engine==='epic'||['Presets','Body','Style','Clothing','Pose'].includes(tab))entry(tab,box)
    return box
  }),foot)
  toggleSidebar(gallery,!gallery.classList.contains('icons'))
}

// The frame has no model imports. The editor binds its tools to these same
// panels after the character files are available.
let opening:ReturnType<typeof createFrame>|null
export function editorFrame(ctx?:Context){
  const frame=opening??createFrame()
  if(!ctx){
    opening=frame
    return frame
  }
  opening=null
  frame.inspector.bind(ctx)
  frame.stage.replaceChildren()
  frame.editor.replaceChildren()
  frame.presetPane.hidden=false
  frame.root.classList.remove('opening')
  return frame
}

function createFrame(){
  const root=document.querySelector<HTMLElement>('#app')!
  root.classList.add('pg-editor-shell')
  const header=h('header','topbar')
  const nav=attr(h('nav','library-rail mode-tabs'),{'aria-label':'Editor sections'})
  const editor=attr(div('tool-panel'),{'aria-label':'Tool controls',role:'region'})
  const presets=div('library-content')
  const presetPane=div('library-pane',presets)
  const gallery=attr(h('aside','gallery pg-particle-panel',nav,presetPane,editor),{'aria-label':'Character editor'})
  gallery.classList.toggle('icons',!pref('sidebar',true))
  gallery.classList.toggle('collapsed',pref('toolsCollapsed',false))
  const inspector=propertyInspector()
  const stage=h('section','stage pg-scene')
  const shade=div('scrim')
  const layout=div('workspace',gallery,handle(root,gallery,true,'tools',()=>nav.offsetWidth-73),stage,handle(root,inspector.root,false,'properties'),inspector.root,shade)
  return {root,header,nav,editor,presets,presetPane,gallery,inspector,stage,shade,layout}
}
