import {libraryFolder,removedFolder,recordLimit,validKind,validId,recordName,recordId,encodeRecord,parseRecord,
  changeable,renamed,samePreset,invalidEntry,unavailable,unsafeFolder,diskFull,tooLarge,takenEntry,removedEntry,
  missingEntry,conflictingCopy,unchanged,dataLimit,hasData,dataName,missingData} from '../library-file.js'

// The same operations over HTTP, for the local server and for Companion.
// send(query,bytes,binary) answers a response or throws an error with its status.
export function httpLibrary(send){
  const query=(kind,id,action,expected)=>'?kind='+encodeURIComponent(kind)+
    (id?'&id='+encodeURIComponent(id):'')+(action?'&'+action+'=1':'')+
    (expected===undefined?'':'&updated='+encodeURIComponent(expected))
  return {
    async list(kind){return (await (await send(query(kind))).json()).records},
    async create(kind,record){await send(query(kind,record.id),encodeRecord(record))},
    async rename(kind,id,name,expected){await send(query(kind,id,'rename',expected),new TextEncoder().encode(JSON.stringify({name})))},
    async remove(kind,id,expected){await send(query(kind,id,'remove',expected),new Uint8Array())},
    async read(kind,id){return new Uint8Array(await (await send(query(kind,id,'data'),undefined,true)).arrayBuffer())},
    async write(kind,id,bytes){await send(query(kind,id,'data'),bytes)}
  }
}

// An error without a status is a lost answer: the preset may or may not be
// written. The same record can be sent twice.
export async function repeatLost(send,reconnect=async()=>true){
  try{return await send()}
  catch(error){
    if(error.status)throw error
    const unsure=()=>Error(error.message+' Check My presets before saving again.')
    if(!await reconnect().catch(()=>false))throw unsure()
    try{return await send()}
    catch(again){throw again.status?again:unsure()}
  }
}

// Which kinds Companion held for this browser. While it is away, a save must not
// go to the browser instead.
const marked='humanoit.companion-presets'
let sessionMarks
function marks(){
  if(sessionMarks)return sessionMarks
  try{return JSON.parse(localStorage.getItem(marked))||{}}catch{return {}}
}
function remember(value){
  try{
    if(Object.keys(value).length)localStorage.setItem(marked,JSON.stringify(value))
    else localStorage.removeItem(marked)
    sessionMarks=undefined
  }catch{sessionMarks=value}
}
export const companionPresets={
  folder:()=>Object.values(marks())[0],
  get:kind=>marks()[kind],
  // Without an ID the mark of this kind goes.
  set(kind,id){
    const {[kind]:_,...rest}=marks()
    remember(id?{...rest,[kind]:id}:rest)
  },
  clear(){remember({})}
}

// The library inside a chosen Projects folder. The store serializes writes.
export function browserLibrary(root){
  const lost=e=>['NotFoundError','NotReadableError'].includes(e.name)
  const absent=e=>{if(e.name!=='NotFoundError')throw e}
  const check=ok=>{if(!ok)throw invalidEntry()}
  // A handle stays when its disk is gone. Only reading it tells.
  async function standing(){
    await root.keys().next()
  }
  async function folder(parts,create){
    let dir=root
    for(const name of parts){
      try{dir=await dir.getDirectoryHandle(name,{create})}
      catch(e){
        if(e.name!=='NotFoundError'||create)throw e
        await standing()
        return
      }
    }
    return dir
  }
  const entry=(dir,name)=>dir.getFileHandle(name).catch(absent)
  async function bytesOf(handle,limit=recordLimit){
    const file=await handle.getFile()
    if(file.size>limit)throw tooLarge()
    return new Uint8Array(await file.arrayBuffer())
  }
  async function read(dir,name,limit){
    const handle=dir&&await entry(dir,name)
    return handle?bytesOf(handle,limit):undefined
  }
  async function fill(handle,bytes,expected){
    const stream=await handle.createWritable({mode:'exclusive'})
    try{
      await stream.write(bytes)
      // The writable stages its changes until close. Refuse a file changed
      // by another program since it was opened, including a colliding save.
      unchanged(await bytesOf(handle),expected)
      await stream.close()
    }catch(e){
      await stream.abort().catch(()=>{})
      throw e
    }
  }
  async function add(dir,name,bytes){
    const handle=await dir.getFileHandle(name,{create:true})
    try{await fill(handle,bytes,new Uint8Array())}
    catch(e){
      // A new file leaves an empty one behind, which must not stay.
      const empty=await handle.getFile().then(file=>!file.size,()=>false)
      if(empty)await dir.removeEntry(name).catch(()=>{})
      throw e
    }
  }
  async function deleted(kind,name,record){
    const gone=await folder([libraryFolder,kind,removedFolder])
    const handle=gone&&await entry(gone,name)
    if(!handle)return false
    return record?samePreset(await bytesOf(handle),record):(await handle.getFile()).size>0
  }

  // A folder under this name is no copy, and hides no other record.
  const gone=(kind,record)=>deleted(kind,recordName(record.id),record).catch(e=>{
    if(e.name!=='TypeMismatchError'&&e.status!==413)throw e
  })

  async function list(kind){
    check(validKind(kind))
    const dir=await folder([libraryFolder,kind]),records=[]
    if(!dir)return records
    for await(const handle of dir.values()){
      const id=recordId(handle.name)
      if(!id||handle.kind!=='file')continue
      try{
        const {record}=parseRecord(await bytesOf(handle),kind,id)
        if(record)records.push(record)
      }catch(e){
        if(lost(e))await standing()
        else if(!e.status&&e.name!=='TypeMismatchError')throw e
      }
    }
    const found=[]
    for(const record of records)if(!await gone(kind,record))found.push(record)
    // A disk pulled during the list must not look like an empty library.
    if(!found.length&&!await folder([libraryFolder,kind]))throw unavailable()
    return found
  }
  async function create(kind,record){
    const bytes=encodeRecord(record)
    check(validKind(kind)&&validId(record.id)&&parseRecord(bytes,kind,record.id).record)
    const name=recordName(record.id)
    if(await deleted(kind,name))throw removedEntry()
    const dir=await folder([libraryFolder,kind],true)
    if(hasData(kind)){
      const data=await entry(dir,dataName(record.id))
      if(!data||!(await data.getFile()).size){
        await standing()
        throw missingData()
      }
    }
    const old=await read(dir,name)
    if(old){
      if(!samePreset(old,record))throw takenEntry()
      return
    }
    await add(dir,name,bytes)
    if(await deleted(kind,name))throw removedEntry()
  }
  async function rename(kind,id,label,expected){
    check(validKind(kind)&&validId(id))
    const name=recordName(id)
    if(await deleted(kind,name))throw removedEntry()
    const dir=await folder([libraryFolder,kind])
    // Opened without create, so that a deleted preset does not come back.
    const handle=dir&&await entry(dir,name)
    if(!handle)throw missingEntry(kind)
    const old=await bytesOf(handle)
    await fill(handle,renamed(old,kind,id,label,expected),old)
    // A local server on the same folder does not share the store's lock.
    if(await deleted(kind,name))throw removedEntry()
  }
  // The complete copy comes first, so that a delete is never lost half way.
  async function remove(kind,id,expected){
    check(validKind(kind)&&validId(id))
    const name=recordName(id),dir=await folder([libraryFolder,kind])
    const removed=await folder([libraryFolder,kind,removedFolder])
    const copy=await read(removed,name)
    const old=await read(dir,name)
    if(!old){
      if(copy?.length){changeable(copy,kind,id);return}
      await standing()
      throw missingEntry(kind)
    }
    changeable(old,kind,id,expected)
    const backup=removed??await folder([libraryFolder,kind,removedFolder],true)
    if(copy?.length)unchanged(copy,old,conflictingCopy)
    else await add(backup,name,old)
    unchanged(await read(backup,name),old,conflictingCopy)
    unchanged(await read(dir,name),old)
    await dir.removeEntry(name)
  }

  async function load(kind,id){
    check(hasData(kind)&&validId(id))
    const dir=await folder([libraryFolder,kind])
    const bytes=await read(dir,dataName(id),dataLimit)
    if(!bytes?.length){
      await standing()
      throw missingData()
    }
    // A delete keeps the data, which must not be served after it.
    const record=await read(dir,recordName(id))
    if(!record){
      await standing()
      throw missingEntry(kind)
    }
    if(await gone(kind,changeable(record,kind,id)))throw missingEntry(kind)
    return bytes
  }
  // The data comes before its record, and never changes.
  async function write(kind,id,bytes){
    check(hasData(kind)&&validId(id))
    if(bytes.byteLength>dataLimit)throw tooLarge()
    if(await deleted(kind,recordName(id)))throw removedEntry()
    const dir=await folder([libraryFolder,kind],true)
    const old=await read(dir,dataName(id),dataLimit)
    if(old)unchanged(old,bytes,takenEntry)
    else await add(dir,dataName(id),bytes)
  }

  const guard=run=>async(...args)=>{
    try{return await run(...args)}
    catch(e){
      if(e.status)throw e
      if(lost(e))throw unavailable()
      if(e.name==='QuotaExceededError')throw diskFull()
      if(e.name==='TypeMismatchError')throw unsafeFolder()
      throw e
    }
  }
  return {list:guard(list),create:guard(create),rename:guard(rename),remove:guard(remove),
    read:guard(load),write:guard(write)}
}
