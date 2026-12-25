import '@ui-sdk/web/toggle'
import {stepper} from './nixie/stepper.ts'
import {localTip} from './controls/kbd.ts'
import {drawIcon,type IconName} from './icons.ts'
import type {Child,Choices,Context,Loose,Phase} from './types.ts'

type Attributes=Record<string,string|number|boolean>
type Press=((event:MouseEvent)=>unknown)|null
type Bounds={min:number,max:number}
export type Control=Partial<Bounds>&{id?:string|number,label:string,unit?:string,step?:number,unitsPerPixel?:number,default?:number,[key:string]:Loose}
export const $=<T extends Element=HTMLElement>(query:string,root:ParentNode=document)=>root.querySelector<T>(query)
export const all=<T extends Element=HTMLElement>(query:string,root:ParentNode=document)=>[...root.querySelectorAll<T>(query)]
export const h=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',...children:Child[]):HTMLElementTagNameMap[K]=>{
  const el=document.createElement(tag)
  if(cls)el.className=cls
  el.append(...((children as unknown[]).flat(Infinity) as Child[]).filter(x=>x!=null&&x!==false) as (Node|string)[])
  return el
}
export const div=(cls:string,...kids:Child[])=>h('div',cls,...kids)
export const span=(cls:string,...kids:Child[])=>h('span',cls,...kids)
export const icon=(key:IconName,size=17)=>drawIcon(key,size,{class:'ic'})
export const title=(t:string)=>t.charAt(0).toUpperCase()+t.slice(1)
export const attr=<T extends Element>(el:T,attrs:Attributes)=>{for(const [key,val] of Object.entries(attrs))el.setAttribute(key,String(val));return el}
export const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
export const round=(v:number,k=2)=>Number.isFinite(v)?Number(v.toFixed(k)):0
export function pressed<T extends Element>(el:T,value:unknown):T{
  const item=el.closest('ui-toggle'),group=item?.closest('ui-toggle-group')
  if(item&&group){
    const id=item.value??'',on=group.value.includes(id)
    if(on!==!!value)group.value=value?[id]:group.value.filter(x=>x!==id)
    return el
  }
  const state=String(!!value)
  if(el.getAttribute('aria-pressed')!==state)el.setAttribute('aria-pressed',state)
  return el
}
export const fmt=(v:number|null|undefined,k=2)=>Number.isFinite(v)?Number(v).toFixed(k):'—'
export const slug=(s:string)=>s.trim().replace(/[^\p{L}\p{N} ._-]+/gu,' ').trim().replace(/\s+/g,'-').slice(0,70)||'Humanoit'
export function button(label:string,action?:Press,ico:IconName|''='',cls='',tip=''){
  const el=h('button',cls,ico&&icon(ico),label&&span('',label))
  el.type='button'
  if(tip)el.title=localTip(tip)
  if(action)el.onclick=action
  return el
}
export function tool(ico:IconName,label:string,action:Press,cls=''){
  return attr(button('',action,ico,'tool '+cls,label),{'aria-label':localTip(label)})
}
export const buttonGroup=(label:string,...kids:Child[])=>attr(div('',...kids),{role:'group','aria-label':label,'data-slot':'button-group','data-orientation':'horizontal'})
type Entry=readonly[id:string|number|null,name:string,icon?:IconName]
export function entries(list:Choices):Entry[]{
  if(Array.isArray(list))return list.map(x=>typeof x==='string'?[x,x]:Array.isArray(x)?x as unknown as Entry:[x.id,x.label||x.name,x.icon])
  return Object.entries(list).map(([v,o])=>[v,typeof o==='object'?o.label||o.name||v:o])
}
export function select(label:string,list:Choices,value:unknown,change:(value:string)=>unknown,cls=''){
  const el=attr(h('select'),{'aria-label':label})
  for(const [id,name] of entries(list))el.add(new Option(name,String(id)))
  el.value=String(value)
  el.onchange=()=>change(el.value)
  return div('select '+cls,el,icon('ChevronDown',14))
}
export function choose(label:string,list:Choices,current:unknown,change:(value:Loose)=>unknown,cls=''){
  const root=attr(h('ui-toggle-group','choose '+cls),{'aria-label':label,deselectable:'false'})
  root.value=current==null?[]:[String(current)]
  for(const [id,name,ico] of entries(list)){
    const item=h('ui-toggle','',button(name,()=>change(id),ico))
    item.value=item.dataset.id=String(id)
    root.append(item)
  }
  // Owners repaint after a change, so a refused choice never looks chosen.
  root.addEventListener('valuechange',e=>e.preventDefault())
  return root
}
export function toggle(label:string,checked:unknown,fn:(on:boolean)=>unknown,cls=''){
  const box=h('input');box.type='checkbox';box.checked=!!checked;box.onchange=()=>fn(box.checked)
  return h('label','toggle '+cls,box,span('tick',icon('Check',12)),span('tlabel',label))
}
export function row(label:string,field:Child,cls=''){return div('line '+cls,span('line-label',label),field)}
export function info(text:string){return h('p','hint',text)}
export function note(text:string){return div('note',icon('Info',15),span('',text))}
export function titleRow(name:string,...actions:Child[]){return div('group-title',h('h3','',name),...actions)}
export function section(ctx:Context,name:string,contents:Child,open=false,suffix:Child=null,tag=''){
  const key=[ctx.tab,ctx.sub,tag,name].join('.')
  const sum=h('summary','pg-module-head',icon('ChevronRight',14),span('section-title',name),suffix)
  const box=h('details','section',sum,div('section-inner',contents))
  box.open=ctx.open.get(key)??open
  box.ontoggle=()=>{if(box.isConnected&&!box.hasAttribute('data-filter'))ctx.open.set(key,box.open)}
  return box
}
export const groupBy=<T extends Record<string,Loose>>(items:Iterable<T>,property='group')=>{
  const groups:Record<string,T[]>={}
  for(const c of items)(groups[c[property]]??=[]).push(c)
  return groups
}
let serial=0
// Bound controls always paint the actual controller result. Endpoints need
// 'any' to represent the precise height-scaled native value at both ends.
type SliderOptions={
  aria?:string,cls?:string,tip?:string,readonly?:boolean,ends?:boolean,continuous?:boolean,places?:number,inspect?:unknown
  pin?:HTMLButtonElement|null,pinned?():unknown,disabled?():boolean
  saved?(state:Loose):Loose,current?(state:Loose):Loose,restore?(state:Loose):unknown
  bounds?():Bounds|undefined,factor?():number,unit?():string,actual?():string,title?():string,hover?:((on:boolean)=>void)|null
}
export function slider(ctx:Context,c:Control,read:()=>Loose,write:(value:number,phase:Phase)=>unknown,extra:SliderOptions={}){
  const {label,unit='',step=1}=c
  const id='parameter-'+(++serial)
  const accessible=extra.aria||label
  const name=h('label','param-label',label);name.htmlFor=id
  const value=attr(h('input'),{type:'number','aria-label':accessible+' value',step:'any',inputmode:'decimal'})
  const track=attr(h('input','track'),{type:'range',id,'aria-label':accessible,step:'any'})
  const unitText=span('u',unit)
  const actual=span('actual')
  const box=extra.readonly?div('readout',value,unitText):stepper(track,value,unitText,accessible,
    d=>send(round(+track.value+d*step,6),'commit'),c.unitsPerPixel)
  // Read the checkpoint on demand so Save also updates mounted controls.
  // A paired field may have two different saved values behind one number.
  const reset=!extra.readonly&&extra.saved&&ctx.origin?tool('RotateCcw','Reset '+accessible,()=>{
    const base=ctx.origin.state
    if(extra.restore)extra.restore(base)
    else write(extra.saved!(base),'commit')
  },'reset-value'):null
  const labelRow=div('param-head',name,actual,box,div('param-tools',extra.pin,reset))
  const row=div('param '+(extra.cls||''),labelRow)
  if(c.id!=null)row.dataset.control=String(c.id)
  if(extra.tip)row.title=extra.tip
  const left=span('min'),right=span('max')
  if(extra.readonly){value.readOnly=true;row.classList.add('readonly')}
  if(extra.ends&&!extra.readonly)row.append(div('range-ends',left,right))
  const decimals=extra.places??(step<.1?2:step<1?1:0)
  let min=0,max=0,moving=false,typing=false
  function refresh(){
    const bounds=extra.bounds?.()||c as Bounds
    min=bounds.min;max=bounds.max
    const v=read()
    const scale=extra.factor?.()||1
    const suffix=extra.unit?.()??unit
    track.min=String(min);track.max=String(max)
    track.value=String(Number.isFinite(v)?v:0)
    box.style.setProperty('--amount',(100*clamp((v-min)/(max-min||1),0,1))+'%')
    if(!typing)value.value=fmt(v*scale,decimals)
    if(!extra.readonly){value.min=String(min*scale);value.max=String(max*scale)}
    unitText.textContent=suffix
    if(extra.ends){left.textContent=fmt(min*scale,decimals);right.textContent=fmt(max*scale,decimals)}
    const hint=extra.actual?.()
    actual.textContent=hint||''
    if(extra.title)row.title=extra.title()
    if(extra.pin){
      const set=!!extra.pinned?.()
      pressed(extra.pin,set);row.classList.toggle('pinned',set)
      extra.pin.title=(set?'Release ':'Pin ')+label
    }
    if(reset){
      const saved=extra.saved!(ctx.origin.state)
      const current=extra.current?extra.current(ctx.s):Array.isArray(saved)?extra.saved!(ctx.s):v
      const same=(a:number,b:number)=>a===b||Math.abs(a-b)<1e-8
      const clean=Array.isArray(saved)?saved.every((x,i)=>same(x,current[i])):same(saved,current)
      reset.disabled=clean
      row.classList.toggle('changed',!clean)
      const format=(x:number)=>Number.isFinite(x)?fmt(x*scale,decimals)+suffix:'Automatic'
      const values=Array.isArray(saved)?[...new Set(saved.map(format))].join(' / '):format(saved)
      reset.title='Reset '+accessible+' to '+ctx.resetLabel+' · '+values
      name.title='Double-click · '+reset.title
    }
    if(extra.disabled){
      track.disabled=value.disabled=extra.disabled()
      row.classList.toggle('muted',track.disabled)
      for(const b of box.querySelectorAll('button'))b.disabled=track.disabled
    }
  }
  function send(v:number,phase:Phase){
    if(!Number.isFinite(v))return refresh()
    const x=clamp(v,min,max)
    // Chrome serializes range.value with fewer significant digits than
    // range.min/max. Keep the exact engine endpoint when the thumb hits it.
    const e=Number.EPSILON*64*Math.max(Math.abs(min),Math.abs(max),1)
    const z=x-min<=e?min:max-x<=e?max:extra.continuous?x:clamp(round(step*Math.round(x/step),6),min,max)
    write(z,phase)
    refresh()
  }
  if(!extra.readonly){
    track.oninput=()=>{moving=true;send(+track.value,'drag')}
    const finish=()=>{if(moving){moving=false;send(+track.value,'end')}}
    track.onchange=track.onpointercancel=track.onblur=finish
    track.onkeydown=e=>{
      if(e.key==='Home'||e.key==='End'){
        e.preventDefault()
        send(e.key==='Home'?min:max,'commit')
        return
      }
      const direction=['ArrowUp','ArrowRight'].includes(e.key)?1:['ArrowLeft','ArrowDown'].includes(e.key)?-1:0
      if(!direction)return
      e.preventDefault()
      send(round(+track.value+direction*step*(e.shiftKey?10:1),6),'commit')
    }
    if(reset)name.ondblclick=()=>reset.click()
    value.onfocus=()=>{typing=true;value.select()}
    value.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();value.blur()}
      if(e.key==='Escape'){e.stopPropagation();typing=false;refresh();value.blur()}
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault()
        const d=e.key==='ArrowUp'?1:-1
        value.value=fmt(+value.value+step*d*(e.shiftKey?10:1),decimals)
      }
    }
    value.onblur=()=>{
      const original=fmt(read()*(extra.factor?.()||1),decimals)
      const proposed=value.value
      typing=false
      if(proposed!==''&&original!==proposed)send(+proposed/(extra.factor?.()||1),'commit')
      else refresh()
    }
  }
  const {hover}=extra
  if(hover){
    row.onpointerenter=()=>hover(true)
    row.onpointerleave=()=>hover(false)
    value.addEventListener('focusin',()=>hover(true))
    value.addEventListener('blur',()=>hover(false))
  }
  if(extra.inspect)ctx.bindControl?.(row,c,read,write,extra)
  ctx.watch(refresh)
  return row
}
export function picker(ctx:Context,property:string,label:string,colors:string[],onSet?:(state:Loose)=>void){
  return colorPicker(ctx,label,colors,()=>ctx.s.look[property],(value,phase)=>
    ctx.edit(s=>{s.look[property]=value;onSet?.(s)},phase))
}
export function colorPicker(ctx:Context,label:string,colors:string[],read:()=>string,write:(value:string,phase:Phase)=>void){
  const swatches=div('swatches')
  const buttons=colors.map(hex=>{
    const el=attr(h('button','swatch'),{'aria-label':label+' '+hex,title:hex})
    el.style.background=hex;el.onclick=()=>write(hex,'commit')
    swatches.append(el)
    return [el,hex] as const
  })
  const custom=attr(h('input'),{type:'color','aria-label':/color$/i.test(label)?label:label+' color'})
  custom.oninput=()=>write(custom.value,'drag')
  custom.onchange=()=>write(custom.value,'end')
  swatches.append(h('label','add-color',custom))
  ctx.watch(()=>{
    const v=read()
    if(v)custom.value=v
    buttons.forEach(([el,hex])=>pressed(el,hex===v))
  })
  return div('color-row',span('line-label',label),swatches)
}
export {download} from './download.js'
export function readFile(accept:string){
  return new Promise<File|null>(resolve=>{
    const input=attr(h('input'),{type:'file',accept})
    input.onchange=()=>resolve(input.files?.[0]||null)
    input.oncancel=()=>resolve(null)
    input.click()
  })
}
export function component(ctx:Context,c:Control&{id:string|number},record:(state:Loose)=>Record<string,number>|undefined,options:SliderOptions&{range?:boolean,onSet?(state:Loose,value:number):void}={}){
  const id=c.id,initial=c.default??0
  const read=()=>record(ctx.s)?.[id]??initial
  const apply=(value:number,phase:Phase)=>ctx.edit(s=>{
    record(s)![id]=value
    options.onSet?.(s,value)
    if(options.range)ctx.rebounds=true
  },phase)
  return slider(ctx,c,read,apply,{saved:(s:Loose)=>record(s)?.[id]??initial,
    restore:(base:Loose)=>ctx.edit(s=>{
      const source=record(base)
      if(source&&Object.hasOwn(source,id)){
        record(s)![id]=source[id]!
      }else delete record(s)?.[id]
      if(options.range)ctx.rebounds=true
    }),...options})
}
