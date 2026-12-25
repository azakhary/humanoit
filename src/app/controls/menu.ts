import '@ui-sdk/web/menu'
import {drawIcon,type IconName} from '../icons.ts'
import {ariaKeys,kbd} from './kbd.ts'

type Item=readonly[name:string,icon:IconName|'',run:()=>unknown,shortcut?:string,kind?:''|'danger'|'off']
type Check={check:string,checked:boolean,change(on:boolean):unknown,key?:string}
type Radio={radio:string,value:string|null,options:readonly(readonly[id:string,name:string,key?:string])[],change(id:string):unknown}
type Sub={sub:string,ico?:IconName,choices:MenuChoice[]}
// An action, a divider (null), a checkbox, a radio group or a submenu.
export type MenuChoice=Item|Check|Radio|Sub|null
export const when=(condition:unknown,...choices:MenuChoice[])=>condition?choices:[]
type Drawing=(name:IconName,size:number)=>Element
type Point={x:number,y:number,target:Element}

const drawing:Drawing=(name,size)=>drawIcon(name,size,{class:'ic'})
let current:HTMLElementTagNameMap['ui-menu']|null
export const menuOpen=()=>!!current
// Lists and menus use letters, digits and Escape themselves.
export const ownsKeys=(el:Element)=>!!el.closest?.('ui-select,ui-menu')
export function dismissMenu(){
  current?.remove()
  current=null
}
function el<K extends keyof HTMLElementTagNameMap>(tag:K,props:Partial<HTMLElementTagNameMap[K]>={},...kids:(Node|false|''|undefined)[]){
  const node=Object.assign(document.createElement(tag),props)
  node.append(...kids.filter(kid=>!!kid) as Node[])
  return node
}
const words=(text:string)=>el('span',{textContent:text})
function keyed(item:HTMLElement,shortcut?:string){
  if(!shortcut)return item
  item.setAttribute('aria-keyshortcuts',ariaKeys(shortcut))
  const hint=el('ui-menu-shortcut',{},kbd(shortcut))
  hint.setAttribute('aria-hidden','true')
  const indicator=item.querySelector('ui-menu-item-indicator')
  if(indicator)indicator.before(hint)
  else item.append(hint)
  return item
}
const mark=()=>el('ui-menu-item-indicator',{},drawing('Check',14))
const glyph=(name:IconName|''|undefined,icon:Drawing)=>name&&el('ui-menu-item-icon',{},icon(name,14))

function item([name,ico,run,key,kind]:Item,icon:Drawing,id:string){
  const node=el('ui-menu-item',{value:id,label:name,destructive:kind==='danger',disabled:kind==='off'},glyph(ico,icon),words(name))
  node.addEventListener('select',()=>run())
  return keyed(node,key)
}
function check({check,checked,change,key}:Check,id:string){
  const node=el('ui-menu-checkbox-item',{value:id,label:check,checked,closeOnSelect:true},words(check),mark())
  node.addEventListener('checkedchange',event=>change(event.detail.value))
  return keyed(node,key)
}
function radio({radio,value,options,change}:Radio){
  const group=el('ui-menu-radio-group',{value:value??undefined},el('ui-menu-group-label',{textContent:radio}))
  for(const [id,name,key] of options)
    group.append(keyed(el('ui-menu-radio-item',{value:id,label:name,closeOnSelect:true},words(name),mark()),key))
  group.addEventListener('valuechange',event=>change(String(event.detail.value)))
  return group
}
function sub({sub,ico,choices}:Sub,icon:Drawing,id:string){
  const trigger=el('ui-menu-sub-trigger',{},glyph(ico,icon),words(sub),drawing('ChevronRight',14))
  return el('ui-menu-sub',{},trigger,el('ui-menu-sub-content',{},...build(choices,icon,id+'.')))
}
const isItem=(choice:MenuChoice):choice is Item=>Array.isArray(choice)
function build(choices:MenuChoice[],icon:Drawing,prefix=''):HTMLElement[]{
  // Callers join optional parts, so a divider can end up first, last or doubled.
  const kept=choices.filter((choice,i)=>choice||choices.slice(0,i).some(Boolean)&&choices.slice(i+1).some(Boolean)&&choices[i-1])
  return kept.map((choice,i)=>{
    const id=prefix+i
    if(!choice)return el('ui-menu-separator')
    if(isItem(choice))return item(choice,icon,id)
    if('check' in choice)return check(choice,id)
    return 'radio' in choice?radio(choice):sub(choice,icon,id)
  })
}

// The anchor is the button that opened the menu, or the point that was right-clicked.
export function openMenu(anchor:Element|Point,choices:MenuChoice[],icon:Drawing=drawing,label=''){
  const target=anchor instanceof Element?anchor:anchor.target
  dismissMenu()
  const content=el('ui-menu-content',{sideOffset:4,collisionPadding:8,
    finalFocus:target.closest<HTMLElement>('input,textarea,button,a,[tabindex]')||'none'},...build(choices,icon))
  const menu=el('ui-menu',{},content)
  if(label)content.setAttribute('aria-label',label)
  content.addEventListener('contextmenu',event=>event.preventDefault())
  menu.addEventListener('openchangecomplete',event=>{
    if(event.target!==menu||menu.open)return
    menu.remove()
    if(current===menu)current=null
  })
  ;(target.closest('dialog,[popover]')||document.body).append(menu)
  current=menu
  menu.api.open({anchor:anchor instanceof Element?anchor:{x:anchor.x,y:anchor.y}})
}

export const typing='input:not([type=range],[type=checkbox],[type=radio],[type=color],[type=file]),textarea,[contenteditable]'
type List=(event:MouseEvent)=>MenuChoice[]|undefined|null
export function showContextMenu(event:MouseEvent,label:string,choices:MenuChoice[]|undefined|null){
  if(!choices?.some(Boolean))return
  event.preventDefault()
  const target=event.target as Element
  let {clientX:x,clientY:y}=event
  if(!x&&!y){
    const box=target.getBoundingClientRect()
    x=box.left+8;y=box.bottom
  }
  // Linux sends this event on press. Wait for the release, or it lands on the menu.
  const open=()=>{if(target.isConnected)openMenu({x,y,target},choices,drawing,label)}
  if(event.button===2&&held)addEventListener('pointerup',()=>setTimeout(open),{once:true})
  else open()
}
// Text fields and areas without choices fall through to the page menu.
export function contextMenu(el:HTMLElement,label:string|(()=>string),list:List){
  el.addEventListener('contextmenu',event=>{
    if(event.defaultPrevented||event.shiftKey||(event.target as Element).closest(typing))return
    showContextMenu(event,typeof label==='function'?label():label,list(event))
  })
}
let held=false
addEventListener('pointerdown',event=>{held=event.button===2},true)
for(const type of ['pointerup','pointercancel'])addEventListener(type,()=>{held=false},true)
