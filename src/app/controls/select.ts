import '@ui-sdk/web/select'
import {drawIcon} from '../icons.ts'

type Row={value:string,label:string,disabled?:boolean}
type Group={type:'group',label:string,items:Row[]}
const isOption=(el:Element):el is HTMLOptionElement=>el.tagName==='OPTION'
const isGroup=(el:Element):el is HTMLOptGroupElement=>el.tagName==='OPTGROUP'

const lists=new WeakMap<HTMLSelectElement,HTMLElementTagNameMap['ui-select']>()
let serial=0
type Property={get(this:HTMLSelectElement):string|number,set(this:HTMLSelectElement,value:string|number):void}
const prop=(name:string)=>Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,name) as Property

function nameOf(native:HTMLSelectElement){
  const label=native.getAttribute('aria-label')
  if(label)return label
  const owner=native.closest('label')||native.labels?.[0]
  if(!owner)return native.title
  const copy=owner.cloneNode(true) as HTMLElement
  for(const el of copy.querySelectorAll('select,ui-select,button,input'))el.remove()
  return (copy.textContent??'').trim()
}

function options(native:HTMLSelectElement){
  const items=(parent:Element)=>[...parent.children].filter(isOption).filter(o=>!o.hidden)
    .map((o):Row=>({value:String(o.index),label:o.label,disabled:o.disabled}))
  return [...native.children].flatMap((o):(Row|Group)[]=>isGroup(o)?
    o.hidden?[]:[{type:'group',label:o.label,items:items(o)}]:
    isOption(o)&&!o.hidden?[{value:String(o.index),label:o.label,disabled:o.disabled}]:[])
}

type Part='ui-select-item'|'ui-select-group'|'ui-select-group-label'
const part=<K extends Part>(name:K,text:string,props:Partial<HTMLElementTagNameMap[K]>={})=>
  Object.assign(document.createElement(name),{textContent:text},props)
const row=(item:Row)=>part('ui-select-item',item.label,{value:item.value,disabled:!!item.disabled})
function rows(items:(Row|Group)[]){
  return items.map(item=>{
    if(!('type' in item))return row(item)
    const group=part('ui-select-group','')
    group.append(part('ui-select-group-label',item.label),...item.items.map(row))
    return group
  })
}

// The native select keeps the value: panels read, set and extend it directly.
// ui-sdk supplies everything the person sees and operates.
export function pickList(native:HTMLSelectElement){
  const known=lists.get(native)
  if(known)return known
  const button=document.createElement('button')
  button.type='button'
  button.append(document.createElement('ui-select-value'),
    drawIcon('ChevronDown',14,{class:'ic'}))
  const trigger=document.createElement('ui-select-trigger')
  trigger.append(button)
  const ui=document.createElement('ui-select')
  const content=document.createElement('ui-select-content')
  content.sideOffset=2
  ui.append(trigger,content)
  let key=''
  function sync(){
    const items=options(native),next=JSON.stringify(items)
    if(next!==key){key=next;ui.items=items;content.replaceChildren(...rows(items))}
    const index=Number(prop('selectedIndex').get.call(native))
    const value=index<0?null:String(index)
    if(ui.value!==value)ui.value=value
    // A hidden option can still be the current value, so it needs a label.
    const text=native.options[index]
    ui.placeholder=text?.hidden?text.label:''
    ui.disabled=native.disabled
    ui.hidden=native.hidden
    ui.translate=native.translate
    const name=nameOf(native)
    if(name&&button.getAttribute('aria-label')!==name)button.setAttribute('aria-label',name)
    const tip=native.title||text?.label||''
    if(button.title!==tip)button.title=tip
  }
  for(const name of ['value','selectedIndex'] as const){
    const {get,set}=prop(name)
    Object.defineProperty(native,name,{configurable:true,get(this:HTMLSelectElement){return get.call(this)},
      set(this:HTMLSelectElement,value:string|number){set.call(this,value);sync()}})
  }
  ui.addEventListener('valuechange',event=>{
    if(event.target!==ui||event.detail.value==null)return
    if(event.detail.value===String(native.selectedIndex))return
    prop('selectedIndex').set.call(native,Number(event.detail.value))
    native.dispatchEvent(new Event('input',{bubbles:true}))
    native.dispatchEvent(new Event('change',{bubbles:true}))
    // The owner may refuse or correct the choice while handling the change.
    queueMicrotask(sync)
  })
  // Letters and arrows belong to the list, not to viewport shortcuts.
  ui.addEventListener('keydown',event=>{
    if(!['Escape','Tab'].includes(event.key)&&!event.metaKey&&!event.ctrlKey)event.stopPropagation()
  })
  // A click inside a wrapping label would also open the hidden native list.
  ui.addEventListener('click',event=>event.preventDefault())
  const wrapper=native.closest('label')
  if(wrapper&&!wrapper.htmlFor){
    button.id='pick-'+(++serial)
    wrapper.htmlFor=button.id
  }
  native.addEventListener('change',sync)
  native.addEventListener('focus',()=>button.focus())
  native.classList.add('ui-native-select')
  native.tabIndex=-1
  native.setAttribute('aria-hidden','true')
  new MutationObserver(sync).observe(native,{childList:true,subtree:true,characterData:true,attributes:true,
    attributeFilter:['disabled','hidden','title','aria-label','label','translate']})
  lists.set(native,ui)
  native.after(ui)
  sync()
  return ui
}

const vanilla=(el:Element):el is HTMLSelectElement=>el.matches('select:not([data-native])')
// Panels also build selects from HTML strings. Watching the page covers every
// one of them, including fields added after a panel has opened.
export function installSelects(root=document.body){
  const element=(node:Node):node is Element=>node.nodeType===1
  const each=(node:Node,fn:(el:HTMLSelectElement)=>void)=>{
    if(!element(node))return
    if(vanilla(node))fn(node)
    for(const el of node.querySelectorAll<HTMLSelectElement>('select:not([data-native])'))fn(el)
  }
  each(root,pickList)
  new MutationObserver(records=>{
    for(const record of records){
      for(const node of record.removedNodes)if(element(node)&&vanilla(node)&&!node.isConnected)lists.get(node)?.remove()
      for(const node of record.addedNodes)if(node.isConnected)each(node,el=>{
        const ui=pickList(el)
        if(el.nextSibling!==ui)el.after(ui)
      })
    }
  }).observe(root,{childList:true,subtree:true})
}
