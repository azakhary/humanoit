import {showContextMenu,typing,type MenuChoice} from './menu.ts'

export type PageChoices=(target:Element)=>MenuChoice[]
type Field=HTMLInputElement|HTMLTextAreaElement
let choices:PageChoices=()=>[]
let report:(message:string)=>void=()=>{}
export function setPageChoices(next:PageChoices,notify:(message:string)=>void){
  choices=next
  report=notify
}

const copy=(text:string)=>navigator.clipboard.writeText(text).catch(()=>report('Allow clipboard access in your browser to copy.'))
function chosen(field:Field){
  // Number inputs do not report a selection, so they copy the whole value.
  const {selectionStart:from,selectionEnd:to,value}=field
  return from==null||to==null?value:value.slice(from,to)
}
function fieldChoices(field:Field):MenuChoice[]{
  const secret=field.type==='password',locked=field.readOnly||field.disabled
  const text=secret?'':chosen(field)
  const range=[field.selectionStart,field.selectionEnd] as const
  // execCommand keeps the browser's own undo history and sends input events.
  const type=(command:'insertText'|'delete',value='')=>{
    if(!field.isConnected)return
    field.focus()
    if(range[0]==null)field.select()
    else field.setSelectionRange(...range)
    document.execCommand(command,false,value)
  }
  return [
    ['Cut','Scissors',async()=>{await copy(text);type('delete')},'⌘X',text&&!locked?'':'off'],
    ['Copy','Copy',()=>copy(text),'⌘C',text?'':'off'],
    ['Paste','FileText',async()=>{
      const pasted=await navigator.clipboard.readText().catch(()=>null)
      if(pasted==null)report('Allow clipboard access in your browser, or press the paste keys.')
      else if(pasted)type('insertText',pasted)
    },'⌘V',locked?'off':''],
    ['Select all','Scan',()=>{field.focus();field.select()},'⌘A',field.value?'':'off']
  ]
}
function linkChoices(link:HTMLAnchorElement):MenuChoice[]{
  return [
    ['Open in new tab','ExternalLink',()=>window.open(link.href,'_blank','noopener,noreferrer')],
    ['Copy link','Link2',()=>copy(link.href)]
  ]
}
function selected(target:Element){
  const selection=getSelection()
  return selection&&!selection.isCollapsed&&selection.containsNode(target,true)?selection.toString():''
}
export function choicesFor(target:Element):MenuChoice[]{
  const field=target.closest<Field>(typing),link=target.closest<HTMLAnchorElement>('a[href]'),text=field?'':selected(target)
  const list:MenuChoice[]=[
    ...(field&&'value' in field?fieldChoices(field):[]),null,
    ...(link?linkChoices(link):[]),null,
    ...(text?[['Copy','Copy',()=>copy(text),'⌘C'] as const]:[]),null,
    ...choices(target)
  ]
  return list.some(Boolean)?list:[['Reload page','RefreshCw',()=>location.reload(),'⌘R']]
}
// Shift + right-click still opens the browser's menu.
export function installPageMenu(){
  document.addEventListener('contextmenu',event=>{
    if(event.defaultPrevented||event.shiftKey||!(event.target instanceof Element))return
    showContextMenu(event,'Page',choicesFor(event.target))
  })
}
