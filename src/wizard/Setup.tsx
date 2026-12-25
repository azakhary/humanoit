import {useEffect,useRef,useState,type ComponentType,type ReactNode} from 'react'
import type {IconProps} from '../app/react-icons.tsx'
import type {CardProps,Integration} from './types.ts'
import {Box,ChevronRight,Copy,Images,Link2} from '../app/react-icons.tsx'
import {getIntegrationStatus} from '../app/api-keys.js'
import {ensureCompanion,mcpLauncher} from '../platform/companion.js'
import './setup.css'

type Service='gemini'|'tripo'
// undefined while the status loads, null when it cannot be read.
type Keys=Partial<Record<string,unknown>>|null|undefined
function useKeys(){
  const [keys,setKeys]=useState<Keys>()
  useEffect(()=>{
    let version=0
    async function refresh(){
      const current=++version
      const result=await getIntegrationStatus().catch(()=>null)
      if(current===version)setKeys(result)
    }
    const controller=new AbortController()
    for(const name of ['humanoit-keys-changed','humanoit-companion-changed','focus'])
      window.addEventListener(name,refresh,{signal:controller.signal})
    refresh()
    return ()=>{version++;controller.abort()}
  },[])
  return keys
}

type ProviderProps={
  id:Service,name:string,icon:ComponentType<IconProps>,keys:Keys,allowed:boolean,requesting:boolean
  toggle(id:Service,on:boolean):void,settings:Integration['onSettings'],children?:ReactNode
}
function Provider({id,name,icon:Icon,keys,allowed,requesting,toggle,settings,children}:ProviderProps){
  const disabled=keys?.[id+'Enabled']===false||(id==='tripo'&&keys?.tripoMulti===false)
  const status=keys===undefined?'Checking…':!keys?'Check settings':!keys[id]?'Add API key':
    disabled?'Enable in settings':'Key saved'
  const ready=keys?.[id]&&!disabled
  const label=id==='gemini'?'Allow the assistant to send references to Gemini for paid image generation for this wizard, including after reload':
    'Allow paid Tripo scans for this wizard. Approving the ten views starts a detailed head scan with the paired assistant.'
  return <div className="hw-provider">
    <button type="button" className="hw-provider-link" onClick={()=>settings(id)}
      title={'Open Settings → Integrations → '+name+' to manage your API key'}>
      <Icon size={16}/>
      <span><strong>{name}<em data-ready={!!ready}>{status}<ChevronRight size={12}/></em></strong>
        <small>{children}</small></span>
    </button>
    <button type="button" className="hw-allow" role="switch" aria-checked={allowed}
      aria-label={label} title={label} disabled={!allowed&&(!ready||requesting)}
      onClick={()=>toggle(id,!allowed)}><span/></button>
  </div>
}

function Pairing({assistant,settings}:{assistant:Integration['assistant'],settings:Integration['onSettings']}){
  const paired=assistant.paired,full=assistant.enabled&&assistant.control&&assistant.capture&&assistant.files
  const waiting=assistant.linked&&!paired
  const detail=waiting?'Reconnecting…':!assistant.enabled?'Off':!paired?'Ready to pair':!full?'Limited access':'Connected'
  const hint=waiting?'Start the same assistant. If it reports no saved pairing, open settings and choose Renew pairing and copy.':
    'Open MCP settings to manage pairing and permissions. Copy LLM instructions enables all three permissions in this browser.'
  return <button type="button" className="hw-provider-link hw-pair" onClick={()=>settings('mcp')}
    title={hint}>
    <Link2 size={16}/>
    <span><strong>MCP<em data-ready={paired&&full}>{detail}<ChevronRight size={12}/></em></strong>
      <small>{!full?'Copy enables control, captures and project files.':paired?'Chats and images accessible.':
        waiting?'Open settings to reconnect or renew.':'Pair to share chats and images.'}</small></span>
  </button>
}

type SetupProps=Pick<CardProps,'state'|'act'|'notify'>&Integration&{allowGeneration:boolean,setAllowGeneration(on:boolean):void}
export function Setup({state,act,assistant,handoff,onSettings,notify,allowGeneration,setAllowGeneration}:SetupProps){
  const [,refresh]=useState(0)
  useEffect(()=>{
    const update=()=>refresh(n=>n+1)
    assistant.changes.addEventListener('change',update)
    return ()=>assistant.changes.removeEventListener('change',update)
  },[assistant])
  const pairing=!assistant.linked&&!assistant.paired
  const keys=useKeys()
  const [pending,setPending]=useState(false)
  const [copying,setCopying]=useState(false)
  const manual=useRef<HTMLDialogElement>(null)
  const request=useRef<AbortController|null>(null)
  const copyRequest=useRef<AbortController|null>(null)
  useEffect(()=>()=>{
    request.current?.abort()
    copyRequest.current?.abort()
  },[state.id])
  async function toggle(id:Service,enabled:boolean){
    if(enabled){
      const controller=new AbortController()
      request.current=controller
      setPending(true)
      try{
        const available=await ensureCompanion('wizard',{signal:controller.signal} as object).catch(()=>false)
        if(controller.signal.aborted)return
        if(!available)return notify('Connect Humanoit Companion to allow generation.')
      }finally{setPending(false)}
    }
    if(id==='gemini')setAllowGeneration(enabled)
    else await act({type:'tripo',enabled}).catch(()=>{}) // act displays failures
  }
  function copied(){
    handoff.copied()
    notify('Instructions copied. Paste them into your trusted local assistant to start or resume the build.')
  }
  async function copy(){
    const controller=new AbortController()
    copyRequest.current=controller
    const {signal}=controller
    setCopying(true)
    try{
      if(!assistant.enabled){
        const launcher=await mcpLauncher(signal)
        if(signal.aborted)return
        assistant.enable(true,launcher,{capture:true,files:true})
      }
      for(const scope of ['control','capture','files'] as const)
        if(!assistant[scope])assistant.setPermission(scope,true)
      const text=await handoff.text()
      if(signal.aborted)return
      try{
        await navigator.clipboard.writeText(text)
      }catch{
        if(signal.aborted||!manual.current)return
        const area=manual.current.querySelector('textarea')!
        area.value=text
        manual.current.showModal()
        area.select()
        return
      }
      copied()
    }catch(error){
      if(!signal.aborted)notify(error.message)
    }finally{setCopying(false)}
  }
  return <section className="hw-setup" aria-label="Wizard integrations">
    <Provider id="gemini" name="Nano Banana" icon={Images} keys={keys} settings={onSettings}
      allowed={allowGeneration} toggle={toggle} requesting={pending}>
      Paid previews · Saved for this wizard
    </Provider>
    <Provider id="tripo" name="Tripo" icon={Box} keys={keys} settings={onSettings}
      allowed={state.tripo} toggle={toggle} requesting={pending}>
      Detailed head scan on approval · Paid
    </Provider>
    <Pairing assistant={assistant} settings={onSettings}/>
    <button type="button" className="hw-copy" onClick={copy} aria-label="Copy LLM instructions"
      disabled={copying} aria-busy={copying}
      aria-describedby={pairing?'hw-pair-code':undefined}
      data-next={state.started&&!state.instructionsCopied&&state.nodes.ideation.status==='ready'}
      title="Enables MCP with editor control, viewport captures and project files. Shares wizard chats and images. Paste only into a trusted local assistant.">
      <Copy size={14}/><span>Copy LLM instructions
        {pairing&&<small id="hw-pair-code">Includes one-time MCP code</small>}</span>
    </button>
    <dialog key={state.id} ref={manual} className="hw-copy-manual" aria-label="Copy LLM instructions"
      onClose={e=>{e.currentTarget.querySelector('textarea')!.value=''}}>
      <h3>Copy the selected text into your trusted local assistant.</h3>
      <textarea readOnly aria-label="LLM instructions" onCopy={e=>{
        const area=e.currentTarget
        if(area.value&&area.selectionStart===0&&area.selectionEnd===area.value.length)copied()
      }}/>
      <button type="button" className="hw-copy" onClick={()=>manual.current?.close()}>Done</button>
    </dialog>
  </section>
}
