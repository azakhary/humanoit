// Animation → Library → Prompt. Type what the character does, get a clip.
import {promptStatus,makeMotion} from '../motion/prompted.js'
import {pref,setPref} from './preferences.js'
import {attr,button,clamp,div,h,info,span,titleRow} from './ui.js'

const lengths={min:1,max:10,default:4}
const hints={off:'Start a motion provider, then check again.',loading:'Waiting for the motion provider.',
  failed:'The motion provider reported a problem. See its window.'}

// player: add(clip,name) lists a clip, play(id) starts it, and task changes
// whenever a preview starts or stops.
export function promptPanel(ctx,player){
  const takes=new Map()
  let state='asking',problem,asked=false,busy=false,timer,go
  let seconds=clamp(Number(pref('prompt.seconds',lengths.default))||lengths.default,lengths.min,lengths.max)
  // One set of fields serves every rebuild, so typing survives a new clip.
  const field=attr(h('textarea','prompt-text'),{rows:3,maxlength:2000,'aria-label':'Motion prompt',
    placeholder:'walks forward, then waves'})
  const length=attr(h('input','prompt-seconds'),{type:'number',min:lengths.min,max:lengths.max,step:'any',
    'aria-label':'Seconds for each action'})
  length.value=String(seconds)
  const ready=()=>{go.disabled=busy||!field.value.trim()}
  field.oninput=()=>ready()
  field.onkeydown=e=>{
    if(e.isComposing)return
    // The editor leaves Esc to a focused field. Here it ends the preview too.
    if(e.key==='Escape'){
      field.blur()
      if(ctx.motion.active||ctx.motion.loading)ctx.motion.cancelPreview()
    }
    if(e.key!=='Enter'||e.shiftKey)return
    e.preventDefault();make()
  }
  length.onchange=()=>{
    if(length.value&&Number.isFinite(+length.value))setPref('prompt.seconds',seconds=clamp(+length.value,lengths.min,lengths.max))
    length.value=String(seconds)
  }
  // Rebuilding another page would end a drag or a recording there. This one
  // is rebuilt when the user returns.
  const open=()=>ctx.tab==='Animation'&&ctx.sub==='Library'
  const refresh=()=>{if(open())ctx.panel(true)}
  async function check(){
    asked=true
    const next=await promptStatus()
    clearTimeout(timer)
    if(next.state==='loading')timer=setTimeout(check,1500)
    if(next.state===state&&next.error===problem)return
    state=next.state;problem=next.error;refresh()
  }
  // The clip carries its prompt as a name, short enough for a heading. The
  // number of a repeat comes first, because the list cuts off long names.
  function nameOf(prompt){
    const line=prompt.replace(/[\s,]*\n\s*/g,', '),name=line.length>80?line.slice(0,79)+'…':line
    const take=(takes.get(name)||0)+1
    takes.set(name,take)
    return take>1?take+' · '+name:name
  }
  // Making a motion blocks nothing. A clip that finishes after the user opened
  // another page or preview is listed, without starting it.
  async function make(){
    const prompt=field.value.trim()
    if(busy||!prompt)return
    busy=true;refresh()
    const {task}=player
    try{
      const id=player.add(await makeMotion(prompt,seconds),nameOf(prompt)),stayed=open()&&task===player.task
      busy=false;refresh()
      if(stayed)await player.play(id)
    }catch(error){
      busy=false
      ctx.error(error);refresh()
      if(error.status===503)check()
    }
  }
  return function panel(){
    if(!asked)check()
    const area=div('pad stack prompt-panel')
    if(state==='none'||state==='asking'){area.hidden=true;return area}
    area.append(titleRow('Prompt'))
    if(state!=='ready'){
      area.append(info(state==='failed'&&problem||hints[state]),button('Check again',check,'RefreshCw','secondary fill'))
      return area
    }
    const typing=[field,length].find(x=>x===document.activeElement)
    if(typing)queueMicrotask(()=>typing.focus({preventScroll:true}))
    go=button(busy?'Making…':'Make',make,'Sparkles','primary fill')
    ready()
    area.append(field,div('prompt-row',h('label','prompt-length',span('','Seconds'),length),go))
    return area
  }
}
