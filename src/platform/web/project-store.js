import {mountProjects} from '../../app/project-catalog.js'
import {problem} from '../project-file.js'
import {handles} from './handles.js'
import {directoryPicker} from '../directory-picker.js'
import {browserProjects} from './projects.js'
import {listHairstyles,readHairstyle} from './hairstyles.js'
import {companionFolder,companionProjects} from './companion-projects.js'
import {companion} from './companion.js'
import {browserLibrary,repeatLost,companionPresets} from './library.js'
import {folderChanged,listOutdated} from '../library-file.js'

const permission={mode:'readwrite'}
const changed=()=>problem(409,'The Projects folder changed. Choose a folder and save a new copy.')
const selectFolder=()=>{
  if(!window.showDirectoryPicker)throw Error('Open this editor in a browser that supports folder access.')
  return directoryPicker('humanoit-projects-readwrite',()=>window.showDirectoryPicker({id:'humanoit-projects',...permission}))
}

// Serialize changes to the remembered folder and writes from other tabs.
// Do not hold a lock while the user is interacting with a permission prompt.
function exclusive(run){
  return navigator.locks?navigator.locks.request('humanoit.project-files',run):run()
}

export async function createProjectStore({
  storage=handles,pick=selectFolder,lock=exclusive,remote=()=>null,
  ensure=()=>companion.ensure('connection',{interactive:false}),
  notify=()=>window.dispatchEvent(new CustomEvent('humanoit-projects-changed'))
}={}){
  const load=()=>storage(store=>store.get('workspace'))
  let current,connected=false
  function select({projects,id},sessionOnly=false){
    current={projects,id,sessionOnly,files:{...browserProjects(projects,id),library:browserLibrary(projects),
      listHairstyles:()=>listHairstyles(current),readHairstyle:(row,thumbnail)=>readHairstyle(current,row,thumbnail)}}
  }
  // A folder chosen in this browser always wins. Companion's own folder is
  // the fallback while none is connected, as in a headless browser.
  const active=()=>connected?current:remote()??current
  // Startup is a permission query only. A remembered folder can be
  // reauthorized explicitly from Open, Save As or Settings.
  const stored=await load().catch(()=>null)
  if(stored?.projects&&stored.id){
    select(stored)
    try{connected=await stored.projects.queryPermission(permission)==='granted'}catch{}
  }
  function setConnected(value){
    if(value===connected)return
    connected=value
    notify()
  }
  async function authorize(){
    const entry=active()
    if(entry&&entry!==current)return true
    if(!entry)throw Error('Choose a Projects folder first.')
    try{await entry.files.authorize()}
    catch(error){
      if(entry===current)setConnected(false)
      throw error
    }
    if(entry!==current)throw changed()
    setConnected(true)
    return true
  }
  async function choose(){
    let projects
    try{
      projects=await pick()
      if(await projects.queryPermission(permission)!=='granted'&&await projects.requestPermission(permission)!=='granted')
        throw Error('Allow read and write access or choose another Projects folder.')
    }catch(error){
      if(error.name==='AbortError')return false
      throw error
    }
    return lock(async()=>{
      // Reuse a folder ID only for the identical directory. Different
      // directories can contain identical filenames and byte-for-byte copies.
      const previous=await load().catch(()=>null)
      const same=previous?.id&&await previous.projects?.isSameEntry(projects).catch(()=>false)
      const record={projects,id:same?previous.id:crypto.randomUUID()}
      let sessionOnly=false
      try{await storage(store=>store.put(record,'workspace'),'readwrite')}
      catch{sessionOnly=true}
      select(record,sessionOnly)
      connected=true
      notify()
      return true
    })
  }
  async function forget(){
    const entry=current
    if(!entry){
      // Without a folder of this browser, what is left to forget is Companion's.
      if(companionPresets.folder()){
        companionPresets.clear()
        notify()
      }
      return
    }
    return lock(async()=>{
      if(entry!==current)throw changed()
      // Never remove a different tab's more recent choice or a pack handle.
      if(!entry.sessionOnly&&(await load())?.id===entry.id)
        await storage(store=>store.delete('workspace'),'readwrite')
      current=null
      connected=false
      notify()
    })
  }
  async function access(folderId,action,moved=changed){
    const entry=active()
    if(!entry||folderId!==entry.id)throw moved()
    if(!connected&&entry===current)throw Error('Allow access to the Projects folder or choose another folder.')
    try{
      const result=await action(entry)
      if(active()!==entry)throw moved()
      return result
    }catch(error){
      if(entry===current&&['NotAllowedError','SecurityError'].includes(error.name)){
        setConnected(false)
        throw Error('Folder access was denied. Allow access or choose another Projects folder.')
      }
      throw error
    }
  }
  // A remembered browser folder can change in another tab. Companion's cannot.
  async function unchanged(entry,moved=changed){
    if(entry===current&&!entry.sessionOnly&&(await load())?.id!==entry.id)throw moved()
  }
  const source=()=>connected?'browser':remote()?'companion':null
  // One change of a saved preset, in the folder it was made for.
  const change=(folderId,action)=>lock(()=>access(folderId,async entry=>{
    await unchanged(entry,folderChanged)
    return action(entry.files.library,entry)
  },folderChanged))
  const library={
    get unavailable(){return active()?.files.library?.unavailable},
    get state(){
      // A connection without preset access keeps using the browser as before,
      // unless presets were already being saved to a Companion folder.
      if(this.unavailable)return companionPresets.folder()?'locked':'browser'
      return source()?'ready':current||companionPresets.folder()?'locked':'none'
    },
    get folder(){return this.state==='browser'?undefined:active()?.id??companionPresets.folder()},
    get outfits(){
      const entry=active()
      // Companion's approval names hand and foot presets only.
      if(entry&&entry!==current)return {state:'browser'}
      return {state:connected?'ready':current?'locked':'none',folder:current?.id}
    },
    read(kind,id,folderId){
      return access(folderId,entry=>entry.files.library.read(kind,id),folderChanged)
    },
    list(kind){
      return access(active()?.id,async entry=>{
        const records=await entry.files.library.list(kind)
        if(entry!==current&&entry===active()){
          if(records.length)companionPresets.set(kind,entry.id)
          else if(companionPresets.get(kind)===entry.id)companionPresets.set(kind)
        }
        return records
      },listOutdated)
    },
    create(kind,record,folderId,data){
      let http=false,lost=false
      const send=()=>change(folderId,async(files,entry)=>{
        if(data)await files.write(kind,record.id,data)
        if(entry===current)return files.create(kind,record)
        http=true
        const before=companionPresets.get(kind)
        companionPresets.set(kind,entry.id)
        try{await files.create(kind,record)}
        catch(error){
          // A refusal means nothing was written, unless an earlier answer was lost.
          if(!error.status)lost=true
          else if(!lost)companionPresets.set(kind,before)
          throw error
        }
      })
      // Only Companion can lose an answer. It reconnects first.
      return repeatLost(send,async()=>http&&await ensure()&&active()?.id===folderId)
    },
    rename(kind,id,name,folderId,expected){return change(folderId,files=>files.rename(kind,id,name,expected))},
    remove(kind,id,folderId,expected){return change(folderId,files=>files.remove(kind,id,expected))}
  }
  return {
    library,
    get id(){return active()?.id},
    get folder(){return active()?.files.folder??''},
    get projectsName(){return active()?.projects.name??null},
    get connected(){return source()!==null},
    get source(){return source()},
    get sessionOnly(){return active()?.sessionOnly??false},
    authorize,choose,forget,
    async list(){
      if(!source())return []
      return access(active().id,entry=>entry.files.list())
    },
    read(file,folderId=active()?.id){
      return access(folderId,entry=>entry.files.read(file))
    },
    async listHairstyles(){
      if(!source())return []
      return access(active().id,entry=>entry.files.listHairstyles())
    },
    readHairstyle(row,thumbnail=false){
      return access(row.folderId,entry=>entry.files.readHairstyle(row,thumbnail))
    },
    readMesh(file,folderId){
      return access(folderId,entry=>entry.files.readMesh(file))
    },
    saveGlb(file,bytes,folderId,signal){
      return lock(()=>access(folderId,async entry=>{
        await unchanged(entry)
        return entry.files.saveGlb(file,bytes,signal)
      }))
    },
    save(file,bytes,version,folderId=version?undefined:active()?.id,signal){
      return lock(()=>access(folderId,async entry=>{
        await unchanged(entry)
        return entry.files.save(file,bytes,version,signal)
      }))
    }
  }
}

// Keep one entry per folder so a reconnect to the same Companion does not
// look like a different workspace.
function companionEntry(){
  let entry
  return ()=>{
    const id=companion.enabled('projects')?companion.services.projects.folder:null
    if(id!==entry?.id)entry=id?{id,projects:{name:companionFolder},files:companionProjects(id)}:null
    return entry
  }
}

export async function openProjectStore(){
  const remote=companionEntry()
  const store=await createProjectStore({remote})
  let last=null,lastAccess
  window.addEventListener('humanoit-companion-changed',()=>{
    const id=remote()?.id??null
    const access=companion.services.projects?.library
    if(id===last&&access===lastAccess)return
    last=id
    lastAccess=access
    window.dispatchEvent(new CustomEvent('humanoit-projects-changed'))
  })
  // Only an approval saved in this browser can restore the folder here.
  if(!store.connected)await companion.ensure('connection',{interactive:false}).catch(()=>false)
  mountProjects(store)
  return store
}
