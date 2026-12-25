// Adapted from NixieFX ProjectTopBar. In Humanoit, open documents can
// include unnamed drafts, so the switcher also exposes individual tabs.
import {editorName} from './brand.ts'
import {h,div,span,icon,attr,button,tool} from '../ui.ts'
import {catalog,projectStore} from '../project-catalog.js'
import {shortcutText} from '../controls/kbd.ts'
import {contextMenu,menuOpen,when} from '../controls/menu.ts'
import {hasNewContent} from '../../platform/content.js'
import type {Context,ProjectRow} from '../types.ts'
import './project-bar.css'

const pathOf=(p:ProjectRow)=>p.file?p.path??(p.folder??projectStore.folder)+p.file:p.id?'Saved in this browser':'Unsaved project'

type Widget={el:HTMLElement,label:HTMLButtonElement,close:HTMLButtonElement}

function projectList(ctx:Context,anchor:HTMLElement){
  const dialog=attr(h('dialog','pg-project-list'),{'aria-label':'Switch project'})
  const list=div('pg-project-options')
  const opened=ctx.files.projects()
  function option(row:ProjectRow,action:()=>unknown){
    return button(row.name,()=>{dialog.close();action()},row.current?'Check':'BriefcaseBusiness',
      'pg-project-option',row.name+' · '+pathOf(row))
  }
  list.append(span('pg-welcome-section-label','Open projects'),
    ...opened.map(p=>option(p,()=>ctx.files.switchTo(p.session))))
  const browse=button('Browse projects…',()=>{dialog.close();ctx.files.show()},'FolderOpen','link')
  dialog.append(list,browse)
  document.body.append(dialog)
  const rect=anchor.getBoundingClientRect()
  dialog.style.left=Math.max(6,Math.min(rect.left,innerWidth-286))+'px'
  dialog.style.top=rect.bottom+6+'px'
  anchor.setAttribute('aria-expanded','true')
  dialog.onclose=()=>{dialog.remove();anchor.setAttribute('aria-expanded','false')}
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  dialog.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    const items=[...dialog.querySelectorAll('button')]
    items[(items.indexOf(document.activeElement as HTMLButtonElement)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
  }
  dialog.showModal()
  catalog().then((rows:ProjectRow[])=>{
    if(!dialog.open)return
    const recent=rows.filter(row=>!opened.some(p=>row.file?row.file===p.file&&row.folderId===p.folderId:row.id===p.id))
    if(recent.length)list.append(span('pg-welcome-section-label','Recent projects'),
      ...recent.map(row=>option(row,()=>ctx.files.open(row))))
  }).catch(e=>list.append(div('pg-project-error',e.message)))
}

export function projectBar(ctx:Context){
  const logo=attr(h('img'),{alt:'',src:'./humanoit.png'})
  const openMenu=(e:MouseEvent)=>ctx.menu(e.currentTarget as HTMLElement)
  const brand=attr(button('',openMenu,'','brand','File menu'),{'aria-haspopup':'menu','aria-label':'Humanoit menu'})
  brand.append(logo,editorName())
  const menu=attr(tool('Menu','Project menu',openMenu,'file-menu'),{'aria-haspopup':'menu',title:'File menu'})
  const name=attr(h('input','project-name'),{'aria-label':'Project name',maxlength:80,spellcheck:false})
  const tabs=attr(div('pg-project-tabs'),{'aria-label':'Open projects',role:'group'})
  const reveal=()=>tabs.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
  new ResizeObserver(reveal).observe(tabs)
  ctx.renameProject=()=>{
    const label=tabs.querySelector<HTMLElement>('.active .pg-project-tab-name')
    if(!label||ctx.loading)return
    name.value=ctx.s.name
    label.hidden=true
    label.after(name)
    name.focus()
    name.select()
    reveal()
  }
  name.onblur=()=>{
    if(menuOpen())return
    const value=name.value.trim()
    const label=name.previousElementSibling as HTMLElement
    label.hidden=false
    name.remove()
    if(value&&value!==ctx.s.name)ctx.edit(s=>{s.name=value},'commit',{scene:false})
  }
  name.onkeydown=e=>{
    if(e.key==='Enter')name.blur()
    if(e.key==='Escape'){e.stopPropagation();name.value=ctx.s.name;name.blur()}
  }
  const picker:HTMLButtonElement=attr(tool('ChevronDown','Switch project',()=>projectList(ctx,picker),'pg-project-select'),
    {'aria-haspopup':'dialog','aria-expanded':false})
  const switcher=div('pg-project-switcher',tabs,picker)
  const settings=attr(button('Settings',()=>ctx.preferences(),'Settings','pg-app-btn'),{'aria-label':'Settings',title:'Settings'})
  const open=attr(button('Open',()=>ctx.files.show(),'FolderOpen','pg-app-btn open-project'),{'aria-label':'Open project',title:'Open project ('+shortcutText('⌘O')+')'})
  const mcp=attr(button('MCP',()=>ctx.preferences('mcp'),'Link2','pg-app-btn mcp-settings','AI assistant settings'),
    {'aria-label':'AI assistant settings'})
  const sync=()=>{
    mcp.hidden=!ctx.assistant.enabled
    mcp.title=ctx.assistant.status+' · Open AI assistant settings'
    mcp.dataset.connected=String(ctx.assistant.paired)
  }
  ctx.assistant.changes.addEventListener('change',sync)
  sync()
  const nixie=attr(h('a','pg-app-btn pg-editor-link',icon('Sparkles'),span('','NixieFX',icon('ArrowUpRight'))),
    {href:'https://nixiefx.com/editor/',target:'_blank',rel:'noopener noreferrer',
      title:'Open NixieFX particle editor in a new tab','aria-label':'NixieFX particle editor (opens in a new tab)'})
  const news=attr(button('New content',()=>ctx.preferences('packages'),'Download','pg-app-btn pg-new-content'),
    {'aria-label':'New content',title:'Review new Humanoit content in Packages'})
  news.hidden=true
  const wizard=attr(button('Open wizard',()=>ctx.closeWizard?ctx.closeWizard():ctx.newHuman(),'Waypoints','pg-app-btn pg-open-wizard'),
    {'aria-label':'Open wizard',title:'Open wizard','aria-pressed':false})
  const actions=div('pg-app-actions',nixie,mcp,news,wizard,settings,open)
  let reviewed=false
  const hideNews=()=>{reviewed=true;news.hidden=true}
  window.addEventListener('humanoit-library-seen',hideNews,{once:true})
  // A slow or disconnected Companion must not hold up the project bar.
  hasNewContent().then(available=>{news.hidden=reviewed||!available}).catch(()=>{})
  const root=div('pg-app-tabs pg-project-topbar',menu,brand,switcher,actions)
  const widgets=new Map<object,Widget>()
  function widget(session:object):Widget{
    const label=button('',()=>ctx.files.switchTo(session),'','pg-project-tab-name')
    label.ondblclick=()=>{if(label.getAttribute('aria-current')==='true')ctx.renameProject()}
    const close=tool('X','Close project',()=>ctx.files.close(session),'pg-project-close')
    const el=div('pg-project-tab',label,close)
    contextMenu(el,()=>label.textContent??'',()=>[
      ...when(label.getAttribute('aria-current')==='true',
        ['Rename project…','FileText',()=>ctx.renameProject()],
        ['Save project','Save',()=>ctx.files.save(),'⌘S'],
        ['Save as…','Copy',()=>ctx.files.save(true),'⇧⌘S'],
        ['Download project','FileDown',()=>ctx.downloadProject()]),
      ...when(label.getAttribute('aria-current')!=='true',['Switch to project','FolderOpen',()=>ctx.files.switchTo(session)]),
      null,['Close project','X',()=>ctx.files.close(session)]
    ])
    tabs.append(el)
    const item={el,label,close}
    widgets.set(session,item)
    return item
  }
  let selected:object|undefined
  function update(){
    const projects=ctx.files.projects()
    for(const [session,{el}] of widgets){
      if(!projects.some(p=>p.session===session)){el.remove();widgets.delete(session)}
    }
    for(const p of projects){
      const {el,label,close}=widgets.get(p.session!)||widget(p.session!)
      if(label.textContent!==p.name){
        label.replaceChildren(span('',p.name))
        close.title='Close '+p.name
        close.setAttribute('aria-label',close.title)
      }
      const title=p.name+' · '+pathOf(p)
      if(label.title!==title)label.title=title
      el.classList.toggle('active',!!p.current)
      if(label.ariaCurrent!==String(p.current))label.ariaCurrent=String(p.current)
      if(p.current){
        const title=p.name+' · Humanoit Editor'
        if(document.title!==title)document.title=title
        if(selected!==p.session){
          selected=p.session
          reveal()
        }
      }
    }
  }
  return {root,update}
}
