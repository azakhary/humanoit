import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {Activity,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {Pause,Play,Plus,Workflow,X} from '../app/react-icons.tsx'
import {Pick} from './Pick.tsx'
import {Graph} from './Graph.tsx'
import {Setup} from './Setup.tsx'
import {approveApparel,approveViews,compareExisting,dispatch,downloadScan,imageUrl,newWizard,openWizard,snapshot,subscribe} from './controller.js'
import {isApparel} from './apparel.js'
import type {Context} from '../app/types.ts'
import type {Handoff,Phase,WizardEvent,WizardState} from './types.ts'
import {wizardInstructions} from './handoff.js'
import {nodePhase,reportLifetime,workflowLabel} from './status.js'
import './wizard.css'

// One clock for the header, navigation, cards and wires. Sleep until the
// earliest report expires, even when there are no new wizard events.
function usePhases(state:WizardState){
  const [tick,recheck]=useState(0)
  const phase=useMemo(():Record<string,Phase>=>{
    const now=Date.now()
    return Object.fromEntries(Object.values(state.nodes).map(n=>[n.id,nodePhase(state,n,now)]))
  },[state,tick])
  useEffect(()=>{
    const reports=Object.values(state.nodes).filter(n=>phase[n.id]==='working'&&!n.job)
    if(!reports.length)return
    const expires=Math.min(...reports.map(n=>n.reportedAt??0))+reportLifetime
    const timer=setTimeout(()=>recheck(value=>value+1),Math.max(0,expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[phase,state])
  return phase
}

const reviewTitles:Record<string,string>={previews:'Review 10 views',ideation:'Review portrait',result:'Review character'}
function Wizard({ctx,close}:{ctx:Context,close?:()=>void}){
  const state=useSyncExternalStore(subscribe,snapshot as ()=>WizardState)
  const [busy,pending]=useState(false)
  const [message,setMessage]=useState('')
  const timer=useRef<number>(undefined),navigation=useRef<((id:string)=>void)|null>(null)
  useEffect(()=>{
    if(!message)return
    const clear=()=>setMessage('')
    window.addEventListener('pointerdown',clear,{capture:true,once:true})
    return ()=>window.removeEventListener('pointerdown',clear,true)
  },[message])
  useEffect(()=>{
    setMessage('')
    return ()=>clearTimeout(timer.current)
  },[state.id])
  function notify(text:string){
    setMessage(text)
    clearTimeout(timer.current)
    timer.current=window.setTimeout(()=>setMessage(''),6000)
  }
  async function act(event:WizardEvent){
    pending(true)
    try{
      const {nodeId=''}=event
      const approving=event.type==='approve'&&nodeId==='previews'
      const apparel=event.type==='acceptDraft'||event.type==='approve'&&(isApparel(nodeId)||['assembly','result'].includes(nodeId))
      const next=await (apparel?approveApparel(ctx,state,event):
        approving?approveViews(ctx,state):
        event.type==='compare'?compareExisting(ctx,state,nodeId):
        event.type==='new'?newWizard():dispatch(event)) as unknown as WizardState
      if(event.type==='reject'&&next.nodes[nodeId].decision==='rejected')
        notify(next.nodes[nodeId].title+' rejected. Your feedback and the other fits are saved.')
      if(event.type==='start'&&!next.instructionsCopied)notify('References saved. Copy the LLM instructions above and paste them into your assistant’s chat.')
      if(approving)notify(next.nodes.head.job==='scan'?'10 views approved. Tripo is building the head mesh.':
        next.tripo?'10 views approved. Check Head for the next scan step.':'10 views approved. Body, Head, Hair and Clothing are ready for your agent.')
      return next
    }catch(error){
      notify(error.message)
      throw error
    }finally{pending(false)}
  }
  const submit=(event:WizardEvent)=>act(event).catch(()=>{})
  function replace(){
    if(confirm('Clear this wizard and its private attachments? Saved editor projects and exported files stay on disk.'))
      submit({type:'new'})
  }
  const props={state,busy,act,imageUrl,downloadScan,notify}
  const complete=state.nodes.result!.status==='approved'
  const phase=usePhases(state)
  const label=workflowLabel(state,phase)
  const reviews=state.paused?[]:Object.values(state.nodes).filter(node=>node.status==='review')
  const reviewing=reviews[0]
  const reviewLabel=reviewing&&(reviewTitles[reviewing.id]||'Review '+reviewing.title)
  // Settings and the wizard share the same build request. Generate its
  // contents on demand so a pairing secret never becomes part of state.
  const handoff:Handoff={
    id:state.id,
    text:()=>wizardInstructions(state.id,location.origin,ctx.assistant),
    copied:()=>{
      if(!snapshot().instructionsCopied)
        dispatch({type:'instructionsCopied',wizardId:state.id}).catch(error=>notify(error.message))
    }
  }
  useEffect(()=>{
    ctx.wizardHandoff=handoff
    return ()=>{delete ctx.wizardHandoff}
  },[ctx,state.id])
  return <>
    <header className="hw-header">
      <Workflow size={16}/><h2>Human wizard</h2>
      {reviews.length>1?<Pick className="hw-review-link" label="Review submitted fits" value=""
          onChange={id=>navigation.current?.(id)} placeholder={'Review '+reviews.length+' fits'}
          items={reviews.map(node=>({value:node.id,label:'Review '+node.title}))}/>:reviewing?<button className="hw-review-link" onClick={()=>navigation.current?.(reviewing.id)}>
        {reviewLabel}
      </button>:<span className="hw-state" role="status">{label}</span>}
      {state.started&&!complete&&<button className="secondary" disabled={busy}
        onClick={()=>submit({type:state.paused?'resume':'pause'})}>
        {state.paused?<Play size={14}/>:<Pause size={14}/>}{state.paused?'Resume':'Pause all'}
      </button>}
      <button className="link" aria-label="Start a new wizard" title="Start a new wizard" disabled={busy}
        onClick={replace}><Plus size={15}/><span>New wizard</span></button>
      <button className="tool" aria-label="Back to editor" title="Back to editor · Wizard saved in this browser" onClick={close}><X size={18}/></button>
    </header>
    <Setup key={'setup'+state.id} {...props} assistant={ctx.assistant} handoff={handoff} onSettings={page=>ctx.preferences(page)}
      allowGeneration={state.allowGeneration} setAllowGeneration={enabled=>submit({type:'generation',enabled})}/>
    <Graph key={state.id} navigation={navigation} phase={phase} {...props}/>
    {message&&<button className="hw-notice" role="status" onClick={()=>setMessage('')}>{message}<X size={14}/></button>}
  </>
}

function wizardWorkspace(ctx:Context){
  const panel=document.createElement('section')
  panel.className='hw-root'
  panel.setAttribute('aria-label','Human wizard')
  panel.ondragover=panel.ondrop=event=>{
    event.preventDefault()
    event.stopPropagation()
  }
  const content=document.createElement('div')
  content.className='hw-content'
  panel.append(content)
  const view=createRoot(content)
  // Activity retains the camera, drafts and pending files. Hiding it cleans up
  // effects, including dictation and the editor handoff, before detaching.
  function render(mode:'visible'|'hidden'){
    flushSync(()=>view.render(<Activity mode={mode}><Wizard ctx={ctx} close={ctx.closeWizard}/></Activity>))
  }
  return {panel,render}
}

export async function showWizard(ctx:Context){
  await openWizard()
  if(ctx.closeWizard)return
  const {root,layout,header,toast,busy}=ctx.dom
  const button=header.querySelector('.pg-open-wizard')
  const {panel,render}:ReturnType<typeof wizardWorkspace>=ctx.wizardView??=wizardWorkspace(ctx)
  const home=document.createComment('Editor notifications')
  const wasInert=layout.inert
  if(root.classList.contains('maximized'))ctx.maximize()
  layout.inert=true
  toast.before(home)
  panel.append(toast,busy)
  root.append(panel)
  button.setAttribute('aria-pressed','true')
  button.title='Back to editor'
  history.replaceState({...history.state,wizardOpen:true},'')
  ctx.closeWizard=()=>{
    render('hidden')
    home.replaceWith(toast,busy)
    panel.remove()
    layout.inert=wasInert
    delete ctx.closeWizard
    button.setAttribute('aria-pressed','false')
    button.title='Open wizard'
    const entry={...history.state}
    delete entry.wizardOpen
    history.replaceState(entry,'')
    button.focus({preventScroll:true})
  }
  render('visible')
  panel.querySelector<HTMLElement>('.hw-graph-viewport')?.focus({preventScroll:true})
}
