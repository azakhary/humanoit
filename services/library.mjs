import {createHash,randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {link,lstat,mkdir,open,readdir,rename,stat,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {problem,validate} from '../src/platform/project-file.js'
import {libraryFolder,removedFolder,recordLimit,validKind,validId,validName,recordName,recordId,
  parseRecord,changeable,renamed,samePreset,invalidEntry,unavailable,unsafeFolder,diskFull,tooLarge,takenEntry,
  removedEntry,missingEntry,changedEntry,conflictingCopy,unchanged,dataLimit,hasData,dataName,
  missingData} from '../src/platform/library-file.js'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
// What a disk which was disconnected answers.
const pulled=['ENOENT','ENOTDIR','EIO','ENXIO','ENODEV','ESTALE']
const absent=e=>{if(e.code!=='ENOENT')throw e}

// Windows cannot replace or delete a file while a scanner or a backup has it open.
async function patiently(run){
  for(let tries=0;;tries++){
    try{return await run()}
    catch(e){
      if(process.platform!=='win32'||tries===20||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e
      await wait(50)
    }
  }
}

// Only the default Projects folder can be created on first use. A custom
// path may be a missing volume, even if its parent is still writable.
async function projectsFolder(root,create,previous){
  if(create&&!previous)await mkdir(root,{recursive:true,mode:0o700}).catch(()=>{})
  const found=await lstat(root,{bigint:true}).catch(()=>{})
  // A link to a disk which is not connected leads nowhere.
  if(!found||found.isSymbolicLink()&&!await stat(root).catch(()=>{}))throw unavailable()
  if(!found.isDirectory())throw unsafeFolder()
  if(previous&&(found.dev!==previous.dev||found.ino!==previous.ino))throw unavailable()
  return found
}

// Look again, so that a disk which was pulled meanwhile is not an empty library.
async function standing(...paths){
  for(const path of paths){
    const found=await lstat(path).catch(()=>{throw unavailable()})
    if(!found.isDirectory())throw unsafeFolder()
  }
}

// One level at a time and no links. A recursive mkdir would create a pulled
// disk again on its parent.
async function folder(root,parts,create){
  let path=root
  for(const part of parts){
    path=join(path,part)
    if(create)await mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e})
    const found=await lstat(path).catch(e=>{if(create)throw e;absent(e)})
    if(!found)return
    if(!found.isDirectory())throw unsafeFolder()
  }
  return path
}

// Nothing when there is no such file.
async function read(path,limit=recordLimit){
  // O_NOFOLLOW is not available on every supported platform.
  const source=await lstat(path).catch(absent)
  if(!source)return
  if(!source.isFile())throw unsafeFolder()
  let handle
  try{handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)}
  catch(e){
    if(e.code==='ELOOP')throw unsafeFolder()
    return absent(e)
  }
  try{
    const found=await handle.stat()
    if(!found.isFile())throw unsafeFolder()
    if(found.ino!==source.ino)throw changedEntry()
    if(found.size>limit)throw tooLarge()
    const bytes=Buffer.alloc(found.size)
    for(let offset=0;offset<bytes.length;){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset)
      if(!bytesRead)throw changedEntry()
      offset+=bytesRead
    }
    const after=await handle.stat()
    if(found.size!==after.size||found.mtimeMs!==after.mtimeMs)throw changedEntry()
    return bytes
  }finally{await handle.close()}
}

// A conflicting backup must never hide an unrelated live preset.
async function deleted(dir,name,record){
  const path=join(dir,removedFolder,name)
  const found=await lstat(path).catch(absent)
  if(found&&!found.isFile())throw unsafeFolder()
  if(!found?.size)return false
  if(!record)return true
  const copy=await read(path)
  return !!copy&&samePreset(copy,record)
}

// Companion and the local server can both serve this directory. Serialize
// modifications to one preset across processes, including on exFAT.
async function locked(dir,id,run){
  const path=join(dir,'.'+id+'.lock')
  let lease
  for(let tries=0;!lease;tries++){
    try{lease=await open(path,'wx',0o600)}
    catch(e){
      if(e.code!=='EEXIST')throw e
      if(tries===40)throw problem(409,'This preset is busy. Wait a moment and try again.')
      await wait(25)
    }
  }
  try{return await run(dir)}
  finally{await lease.close();await unlink(path).catch(absent)}
}

// Only a complete, flushed file gets the name. Check again on every retry.
async function publish(dir,name,bytes,expected){
  const tmp=join(dir,'.'+randomUUID()+'.tmp'),dest=join(dir,name)
  await writeFile(tmp,bytes,{flag:'wx',mode:0o600,flush:true}).catch(async e=>{
    if(e.code!=='EEXIST')await unlink(tmp).catch(()=>{})
    throw e
  })
  try{
    await patiently(async()=>{
      if(!expected){
        try{return await link(tmp,dest)}
        catch(e){
          if(e.code==='EEXIST')throw takenEntry()
          // exFAT does not support hard links. Keep the lock and recheck.
          if(!['EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS'].includes(e.code))throw e
        }
      }
      unchanged(await read(dest),expected)
      await rename(tmp,dest)
    })
  }finally{await unlink(tmp).catch(()=>{})}
}

async function body(req,limit=recordLimit){
  const chunks=[]
  let size=0
  // Read to the end, so that the refusal reaches the editor.
  for await(const chunk of req){
    size+=chunk.length
    if(size<=limit)chunks.push(chunk)
  }
  if(size>limit)throw tooLarge()
  return Buffer.concat(chunks)
}

export function libraryRoute(root,createRoot=false){
  let previous

  // A folder or a link under this name is no copy, and hides no other record.
  const gone=(dir,record)=>deleted(dir,recordName(record.id),record)
    .catch(e=>{if(![403,409,413].includes(e.status))throw e})

  async function list(kind){
    const dir=await folder(root,[libraryFolder,kind])
    if(!dir){
      await standing(root)
      return []
    }
    const records=[]
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const id=recordId(entry.name)
      if(!id||!entry.isFile())continue
      try{
        const bytes=await read(join(dir,entry.name))
        if(!bytes){
          await standing(root,dir)
          continue
        }
        const {record}=parseRecord(bytes,kind,id)
        if(record)records.push(record)
      }catch(e){
        // One file which is locked or not readable must not hide the rest.
        if(!e.status&&!['EACCES','EPERM','EBUSY'].includes(e.code))throw e
      }
    }
    // The copies are read after the records, so that a delete meanwhile counts.
    const found=[]
    if(await folder(root,[libraryFolder,kind,removedFolder])){
      for(const record of records)if(!await gone(dir,record))found.push(record)
    }else found.push(...records)
    await standing(root,dir)
    return found
  }

  async function load(kind,id){
    const dir=await folder(root,[libraryFolder,kind])
    const bytes=dir&&await read(join(dir,dataName(id)),dataLimit)
    if(!bytes?.length){
      await standing(root)
      throw missingData()
    }
    // A delete keeps the data, which must not be served after it.
    const record=await read(join(dir,recordName(id)))
    if(!record){
      await standing(root,dir)
      throw missingEntry(kind)
    }
    const saved=changeable(record,kind,id)
    if(await folder(root,[libraryFolder,kind,removedFolder])&&await gone(dir,saved))throw missingEntry(kind)
    await standing(root,dir)
    return bytes
  }

  // The data comes before its record, and never changes.
  async function write(dir,kind,id,bytes){
    await folder(root,[libraryFolder,kind,removedFolder])
    if(await deleted(dir,recordName(id)))throw removedEntry()
    const name=dataName(id)
    const old=await read(join(dir,name),dataLimit)
    if(old){
      if(!old.equals(bytes))throw takenEntry()
      return
    }
    await publish(dir,name,bytes)
  }

  async function create(dir,record,bytes){
    const {kind,id}=record,name=recordName(id),dest=join(dir,name)
    await folder(root,[libraryFolder,kind,removedFolder])
    if(await deleted(dir,name))throw removedEntry()
    if(hasData(kind)){
      const data=await lstat(join(dir,dataName(id))).catch(absent)
      if(!data?.isFile()||!data.size){
        await standing(root,dir)
        throw missingData()
      }
    }
    const old=await read(dest)
    if(old){
      if(!samePreset(old,record))throw takenEntry()
      return
    }
    await publish(dir,name,bytes)
    // A delete may have won while the record was being published.
    if(await deleted(dir,name))throw removedEntry()
  }

  // The name is the only field which changes, so the last rename wins.
  async function change(dir,kind,id,label,expected){
    const name=recordName(id),dest=join(dir,name)
    await folder(root,[libraryFolder,kind,removedFolder])
    if(await deleted(dir,name))throw removedEntry()
    const old=await read(dest)
    if(!old){
      await standing(root,dir)
      throw missingEntry(kind)
    }
    await publish(dir,name,renamed(old,kind,id,label,expected),old)
    if(await deleted(dir,name))throw removedEntry()
  }

  // The complete copy comes first, so that a delete is never lost half way.
  async function remove(dir,kind,id,expected){
    const name=recordName(id),dest=join(dir,name)
    const backup=join(dir,removedFolder,name)
    const copy=await folder(root,[libraryFolder,kind,removedFolder])?await read(backup):undefined
    const old=await read(dest)
    if(!old){
      await standing(root,dir)
      if(copy?.length){changeable(copy,kind,id);return}
      throw missingEntry(kind)
    }
    changeable(old,kind,id,expected)
    if(copy?.length)unchanged(copy,old,conflictingCopy)
    else await publish(await folder(root,[libraryFolder,kind,removedFolder],true),name,old,copy)
    await patiently(async()=>{
      unchanged(await read(backup),old,conflictingCopy)
      unchanged(await read(dest),old)
      await unlink(dest)
    })
  }

  async function handle(req,query){
    const kind=query.get('kind'),id=query.get('id'),data=query.has('data')
    if(!validKind(kind))throw invalidEntry()
    if(data&&(query.get('data')!=='1'||!hasData(kind)||!validId(id)||
      ['rename','remove','updated'].some(name=>query.has(name))))throw invalidEntry()
    const found=await projectsFolder(root,createRoot,previous)
    previous??=found
    if(req.method==='GET')return data?load(kind,id):{records:await list(kind)}
    if(req.method!=='POST')throw problem(405,'Unsupported library request.')
    if(req.headers['content-type']!=='application/octet-stream'||!validId(id))throw invalidEntry()
    const bytes=await body(req,data?dataLimit:recordLimit)
    const expected=query.has('updated')?Number(query.get('updated')):undefined
    if(expected!==undefined&&(!Number.isSafeInteger(expected)||expected<0))throw invalidEntry()
    let run,creating=false
    if(data){
      // Checked before the lock, which waits only a second.
      await validate(bytes,digest)
      creating=true
      run=dir=>write(dir,kind,id,bytes)
    }else if(query.get('rename')==='1'){
      let label
      try{label=JSON.parse(bytes.toString()).name}catch{}
      if(!validName(label))throw invalidEntry()
      run=dir=>change(dir,kind,id,label,expected)
    }else if(query.get('remove')==='1')run=dir=>remove(dir,kind,id,expected)
    else{
      const {record}=parseRecord(bytes,kind,id)
      if(!record)throw invalidEntry()
      creating=true
      run=dir=>create(dir,record,bytes)
    }
    // The disk may have disappeared while the request body was arriving.
    await projectsFolder(root,false,previous)
    const dir=await folder(root,[libraryFolder,kind],creating)
    if(!dir){
      await standing(root)
      throw missingEntry(kind)
    }
    await locked(dir,id,run)
    return {saved:true}
  }

  return async(req,query)=>{
    try{return await handle(req,query)}
    catch(e){
      if(e.status)throw e
      // Never a 404 or an empty library for a folder which is gone.
      if(pulled.includes(e.code))throw unavailable()
      if(e.code==='ENOSPC')throw diskFull()
      if(e.code==='ELOOP')throw unsafeFolder()
      throw problem(500,'Could not access the Humanoit Projects folder.')
    }
  }
}
