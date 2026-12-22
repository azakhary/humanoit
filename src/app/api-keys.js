import {web} from '../platform/host.js'
import {companionEnabled,ensureCompanion,localFetch} from '../platform/companion.js'
import {attr,button,div,h,info,select,span,toggle} from './ui.js'

async function request(changes){
  const response=await localFetch('keys','/api/humanoit/keys',{
    signal:AbortSignal.timeout(15000),
    method:changes?'POST':'GET',redirect:'error',cache:'no-store',mode:'same-origin',
    headers:{'X-Humanoit':'settings','Content-Type':'application/json'},
    body:changes?JSON.stringify(changes):undefined
  },{interactive:false})
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error()
  const status=await response.json()
  if(typeof status.gemini!=='boolean'||typeof status.tripo!=='boolean')throw Error()
  return status
}

// Whether Flow MCP is installed and Tripo MCP is signed in on this computer.
// Sign-in waits while the user approves access in their browser.
async function connection(action){
  const response=await localFetch('keys','/api/humanoit/keys/mcp',{
    signal:AbortSignal.timeout(action==='tripo-login'?310000:15000),
    method:action?'POST':'GET',redirect:'error',cache:'no-store',mode:'same-origin',
    headers:{'X-Humanoit':'settings','Content-Type':'application/json'},
    body:action?JSON.stringify({action}):undefined
  },{interactive:false})
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result)throw Error(result?.error||'')
  return result
}

export async function getIntegrationStatus(){
  if(!web&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname))return null
  if(!companionEnabled('keys'))return null
  return request()
}

// Each integration owns its masked key and permissions. The two pages share
// one lazy status read and one atomic patch to the local account.
export function integrationPages(changed){
  let loading=false,saved,links
  const lifetime=new AbortController()
  function provider(id,title,keyName,options,help,mcpName){
    const input=attr(h('input'),{type:'password',id:'humanoit-'+id,autocomplete:'off',spellcheck:false,maxlength:1024})
    const label=attr(h('label','',keyName+' API key'),{for:input.id})
    const status=span('key-status')
    const message=attr(info(''),{role:'status'})
    const retry=button('Try again',()=>load(true),web?'Link2':'RefreshCw','secondary')
    let remove=false
    const removeButton=button('Remove',()=>{remove=!remove;update();changed()},'','link')
    // The saved choice is named beside the menu, so the active connection
    // stays visible while a different one is pending.
    const sourceMenu=select('Connection',[['key','API key'],['mcp',mcpName]],'key',()=>{update();changed()},'provider-source')
    const source=sourceMenu.querySelector('select')
    const using=span('key-status')
    const mcpState=attr(info(''),{role:'status'})
    let busy=false
    async function sign(action){
      busy=true
      update()
      mcpState.textContent=action==='tripo-login'?'Finish signing in to Tripo in your browser…':'Signing out…'
      let failed
      try{links=await connection(action)}
      catch(e){failed=e.message||'Could not reach Tripo MCP. Check Humanoit Companion and try again.'}
      busy=false
      pages.forEach(p=>p.update())
      if(failed)mcpState.textContent=failed
    }
    const signIn=button('Sign in to Tripo',()=>sign('tripo-login'),'Link2','secondary')
    const signOut=button('Sign out',()=>sign('tripo-logout'),'','link')
    const mcpBox=div('key-field provider-mcp',mcpState,id==='tripo'&&div('split',signIn,signOut))
    const enabled=toggle('Enable '+title,true,()=>{update();changed()},'provider-switch')
    const flags={[id+'Enabled']:enabled.querySelector('input')}
    const permissions=options.map(([key,name,description])=>{
      const control=toggle(name,true,changed)
      flags[key]=control.querySelector('input')
      return div('setting-check',control,info(description))
    })
    const keyField=div('key-field',div('split',label,status),div('split',input,removeButton))
    const content=div('settings-keys',div('provider-state',enabled,info(help)),
      div('key-field',div('split',h('span','','Connection'),using),sourceMenu),keyField,mcpBox,
      div('provider-permissions',permissions),message,retry)
    input.oninput=()=>{update();changed()}
    function update(){
      const active=flags[id+'Enabled'].checked
      for(const [key,box] of Object.entries(flags))box.disabled=!saved||(!active&&key!==id+'Enabled')
      input.disabled=!saved||remove
      removeButton.hidden=!saved?.[id]
      removeButton.textContent=remove?'Undo':'Remove'
      status.textContent=remove?'Remove on save':input.value.trim()?'Update on save':saved?.[id]?'Saved':saved?'Not set':''
      input.placeholder=saved?.[id]?'Paste to replace':'Paste API key'
      const current=saved?.[id+'Source']==='mcp'?'mcp':'key',mcp=source.value==='mcp'
      const name=value=>value==='mcp'?mcpName:'API key'
      source.disabled=!saved
      using.textContent=!saved?'':source.value===current?'Using '+name(current):'Using '+name(current)+' · switches to '+name(source.value)+' on save'
      keyField.hidden=mcp
      mcpBox.hidden=!mcp
      const ready=id==='tripo'?links?.tripoMcp:links?.flowMcp
      // Tripo can end a sign-in early. Keep a way to replace it without signing out.
      signIn.hidden=!links
      signIn.lastElementChild.textContent=ready?'Sign in again':'Sign in to Tripo'
      signOut.hidden=!ready
      signIn.disabled=signOut.disabled=busy
      if(!busy)mcpState.textContent=!links?'Update Humanoit Companion to connect through MCP.':
        id==='tripo'?(ready?'Signed in. Scans run on your Tripo Studio account and use its credits.':'Sign in to run scans on your Tripo Studio account.'):
        ready?'Flow MCP is installed. Images are drawn in its Flow Chrome window with your Google account. Up to 3 references per image.':
          'Flow MCP is not installed. Install flow-mcp in your home folder and run its login once.'
    }
    function show(text,canRetry=false){
      message.textContent=text
      retry.hidden=!canRetry
      retry.lastElementChild.textContent=companionEnabled('keys')?'Try again':companionEnabled('connection')?'Load settings':'Connect companion'
      if(saved)for(const [key,box] of Object.entries(flags))box.checked=saved[key]!==false
      if(saved)source.value=saved[id+'Source']==='mcp'?'mcp':'key'
      update()
    }
    function patch(){
      const changes={}
      if(!saved)return changes
      if(remove)changes[id]=null
      else if(input.value.trim())changes[id]=input.value.trim()
      for(const [key,box] of Object.entries(flags))if(box.checked!==(saved[key]!==false))changes[key]=box.checked
      if(source.value!==(saved[id+'Source']==='mcp'?'mcp':'key'))changes[id+'Source']=source.value
      return changes
    }
    show('')
    return {id,title,content,load,fields:[],account:true,aliases:'api keys credentials tokens '+keyName,
      dirty:()=>Object.keys(patch()).length>0,patch,show,update,input,
      invalid:()=>!remove&&!/^[!-~]{0,1024}$/.test(input.value.trim())}
  }
  const pages=[
    provider('gemini','Nano Banana','Gemini',[
      ['geminiHair','Hair designs','Generate hairstyle concepts and additional views in Hair Studio.'],
      ['geminiLips','Lip textures','Generate a height map from a lip texture.']
    ],'Use Gemini for New Human previews and image generation. Turning this off also disables Vertex AI requests.','Flow MCP'),
    provider('tripo','Tripo','Tripo',[
      ['tripoSingle','Single-image jobs','Build a 3D hairstyle or New Human scan from one approved image.'],
      ['tripoMulti','Multi-view jobs','Build a 3D hairstyle or New Human scan from several angles.']
    ],'Turning this off pauses job checks. Jobs already submitted may still finish and incur charges.','Tripo MCP')
  ]
  // Search can select an integration page. Only the connect button may
  // open a pairing dialog, and no request timeout runs during installation.
  async function load(interactive=false){
    if(saved||loading)return
    const show=(...args)=>pages.forEach(p=>p.show(...args))
    if(!web&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
      show('Open the local Humanoit editor to manage integrations.')
      return
    }
    loading=true
    try{
      if(!companionEnabled('keys')&&(!interactive||!await ensureCompanion('keys',{signal:lifetime.signal}))){
        show(companionEnabled('connection')?'Load API key settings from Humanoit Companion.':'Connect Humanoit Companion to manage API keys on this computer.',true)
        return
      }
      show('Checking integration settings…')
      saved=await request()
      links=await connection().catch(()=>null)
      show('')
    }catch{show(web?'Cannot read settings. Check Humanoit Companion and try again.':'Cannot read settings. Check that the local Humanoit server is running.',true)}
    finally{loading=false}
  }
  function clear(){
    lifetime.abort()
    for(const p of pages)p.input.value=''
  }
  async function save(){
    const changes=Object.assign({},...pages.map(p=>p.patch()))
    try{
      if(!await ensureCompanion('keys',{signal:lifetime.signal}))throw Error()
      await request(changes)
    }catch{throw Error(web?'Could not save integrations. Check Humanoit Companion and try again.':'Could not save integrations. Check the local server and try again.')}
    clear()
    window.dispatchEvent(new Event('humanoit-keys-changed'))
  }
  return {pages,save,clear}
}
