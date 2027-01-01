import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer,request as httpRequest} from 'node:http'
import {chmod,lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,stat,symlink,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {strToU8,zipSync} from 'fflate'
import {projectMiddleware} from '../../services/projects.mjs'
import {browserLibrary,httpLibrary,repeatLost} from '../../src/platform/web/library.js'
import {dataLimit,parseRecord,recordLimit} from '../../src/platform/library-file.js'

const route='/api/humanoit/projects'
const preset=(extra={})=>({format:1,kind:'hand',id:crypto.randomUUID(),name:'Mine',updated:1000,identity:{version:1},...extra})
const text=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value))

async function temporary(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-library-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
const file=(root,record,removed)=>join(root,'Library',record.kind,removed?'removed':'',record.id+'.json')
async function put(root,record,content=record,removed){
  await mkdir(join(root,'Library',record.kind,removed?'removed':''),{recursive:true})
  await writeFile(file(root,record,removed),typeof content==='string'?content:JSON.stringify(content))
}

// The local server with its own project route, and a client of it.
async function serve(t,root){
  const handler=projectMiddleware(root)
  const server=createServer((req,res)=>{
    req.url=req.url.slice(route.length)||'/'
    handler(req,res)
  })
  t.after(()=>{server.close();server.closeAllConnections()})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const call=(query,{headers,...options}={})=>fetch(origin+route+'/library'+query,
    {...options,headers:{origin,'x-humanoit':'projects','content-type':'application/octet-stream',...headers}})
  const library=httpLibrary(async(query,bytes)=>{
    const response=await call(query,bytes?{method:'POST',body:bytes}:{})
    if(!response.ok)throw Object.assign(Error((await response.json()).error),{status:response.status})
    return response
  })
  return {origin,call,library}
}

// A browser folder over a real directory, with the switches a test needs.
function folder(path,flags={}){
  const failed=name=>{throw new DOMException(name,name)}
  const found=async(at,directory)=>{
    if(flags.gone)failed('NotFoundError')
    const s=await stat(at).catch(()=>failed('NotFoundError'))
    if(s.isDirectory()!==directory)failed('TypeMismatchError')
  }
  function entry(at){
    return {
      kind:'file',name:basename(at),
      async getFile(){
        if(flags.unreadable){flags.gone=true;failed('NotReadableError')}
        await found(at,false)
        return new File([await readFile(at)],basename(at))
      },
      async createWritable(){
        let staged
        return {
          async write(bytes){
            if(flags.full)failed('QuotaExceededError')
            staged=bytes
            await flags.duringWrite?.(at)
          },
          async close(){await writeFile(at,staged)},
          async abort(){}
        }
      }
    }
  }
  const names=async()=>{
    await found(path,true)
    return (await readdir(path,{withFileTypes:true}))
  }
  return {
    kind:'directory',name:basename(path),
    async getDirectoryHandle(name,{create}={}){
      const at=join(path,name)
      await found(path,true)
      if(create)await mkdir(at).catch(e=>{if(e.code!=='EEXIST')throw e})
      await found(at,true)
      return folder(at,flags)
    },
    async getFileHandle(name,{create}={}){
      const at=join(path,name)
      await found(path,true)
      if(create)await writeFile(at,'',{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e})
      await found(at,false)
      return entry(at)
    },
    async removeEntry(name){
      await found(join(path,name),false)
      await rm(join(path,name))
    },
    async *keys(){for(const item of await names())yield item.name},
    async *values(){
      for(const item of await names())yield item.isDirectory()?folder(join(path,item.name),flags):entry(join(path,item.name))
    }
  }
}

test('a saved preset is listed by the server and by a browser folder on the same disk',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  const first=preset(),second=preset({kind:'foot',name:'Feet'}),browser=browserLibrary(folder(root))
  await library.create('hand',first)
  await browser.create('foot',second)
  assert.deepEqual(await library.list('hand'),[first])
  assert.deepEqual(await library.list('foot'),[second])
  assert.deepEqual(await browser.list('hand'),[first])
  assert.deepEqual(await (await serve(t,root)).library.list('foot'),[second])
  assert.deepEqual(await readdir(join(root,'Library','hand')),[first.id+'.json'])
  if(process.platform!=='win32'){
    assert.equal((await stat(file(root,first))).mode&0o777,0o600)
    assert.equal((await stat(join(root,'Library','hand'))).mode&0o777,0o700)
  }
})

test('a save never overwrites, and may be sent twice',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  for(const target of [library,browserLibrary(folder(root))]){
    const record=preset()
    await target.create('hand',record)
    await target.create('hand',record)
    const bytes=await readFile(file(root,record))
    await assert.rejects(target.create('hand',{...record,identity:{version:1,other:true}}),{status:409})
    assert.deepEqual(await readFile(file(root,record)),bytes)
  }
})

test('a stale dialog cannot rename or delete the newer version of a preset',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),browser=browserLibrary(folder(root))
  for(const [target,other] of [[library,browser],[browser,library]]){
    const record=preset()
    await target.create('hand',record)
    await other.rename('hand',record.id,'Newer',record.updated)
    await assert.rejects(target.rename('hand',record.id,'Stale',record.updated),{status:409})
    await assert.rejects(target.remove('hand',record.id,record.updated),{status:409})
    const [current]=await target.list('hand')
    assert.equal(current.name,'Newer')
    await target.remove('hand',record.id,current.updated)
    assert.deepEqual(await other.list('hand'),[])
  }
})

test('a save sent again after a rename elsewhere succeeds and keeps the newer name',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),browser=browserLibrary(folder(root))
  for(const [target,other] of [[library,browser],[browser,library]]){
    const record=preset()
    await target.create('hand',record)
    await other.rename('hand',record.id,'Renamed')
    await target.create('hand',record)
    assert.equal((await target.list('hand')).find(row=>row.id===record.id).name,'Renamed')
  }
})

// About 200 kB, within the size limit.
const nested=record=>JSON.stringify({...record,identity:{a:0}}).replace('"a":0','"a":'+'['.repeat(1e5)+']'.repeat(1e5))

test('an extremely nested record is damaged, and the server lives',async t=>{
  const root=await temporary(t),{library,call}=await serve(t,root)
  const good=preset({identity:{version:1,left:{digits:{list:[{width:1}]}}}}),deep=preset(),format=preset()
  await put(root,good)
  await put(root,deep,nested(deep))
  // The version is compared before anything else.
  const nestedFormat=record=>JSON.stringify({...record,format:0}).replace('"format":0','"format":'+'['.repeat(1e5)+']'.repeat(1e5))
  await put(root,format,nestedFormat(format))
  for(const target of [library,browserLibrary(folder(root))])assert.deepEqual(await target.list('hand'),[good])
  for(const content of [nested,nestedFormat]){
    const sent=preset()
    const answer=await call('?kind=hand&id='+sent.id,{method:'POST',body:text(content(sent))})
    assert.equal(answer.status,400)
  }
  assert.deepEqual(await library.list('hand'),[good])
})

test('delete preserves both files when an existing backup differs or is unreadable',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  for(const target of [library,browserLibrary(folder(root))]){
    const record=preset()
    for(const content of ['{',JSON.stringify(preset()),'x'.repeat(recordLimit+1),
      JSON.stringify({...record,format:2}),JSON.stringify({...record,identity:{version:1,other:true}})]){
      await put(root,record)
      await put(root,record,content,true)
      assert((await target.list('hand')).some(entry=>entry.id===record.id))
      await assert.rejects(target.remove('hand',record.id),{status:content.length>recordLimit?413:409})
      assert.equal(await readFile(file(root,record,true),'utf8'),content)
      assert.deepEqual(JSON.parse(await readFile(file(root,record),'utf8')),record)
    }
    await put(root,record,record,true)
    await put(root,record,'{')
    await assert.rejects(target.remove('hand',record.id),{status:409})
    assert.equal(await readFile(file(root,record),'utf8'),'{')
    assert.deepEqual(JSON.parse(await readFile(file(root,record,true),'utf8')),record)
  }
})

test('a concurrent replacement during a browser write is never overwritten or removed',async t=>{
  const root=await temporary(t)
  for(const action of ['create','rename','remove']){
    const record=preset(),replacement={...record,identity:{version:1,changed:true}}
    if(action!=='create')await put(root,record)
    const browser=browserLibrary(folder(root,{duringWrite:()=>put(root,replacement)}))
    await assert.rejects(action==='create'?browser.create('hand',record):action==='rename'?
      browser.rename('hand',record.id,'Renamed'):browser.remove('hand',record.id),{status:409})
    assert.deepEqual(JSON.parse(await readFile(file(root,record),'utf8')),replacement)
    assert((await browser.list('hand')).some(row=>row.id===replacement.id))
  }
})

test('an odd entry in removed does not fail the list',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  const first=preset(),second=preset()
  await put(root,first)
  await put(root,second)
  await mkdir(file(root,first,true),{recursive:true})
  const rows=async target=>(await target.list('hand')).map(row=>row.id).sort()
  const both=[first.id,second.id].sort()
  assert.deepEqual(await rows(library),both)
  assert.deepEqual(await rows(browserLibrary(folder(root))),both)
  await symlink(join(root,'nowhere'),file(root,second,true))
  assert.deepEqual(await rows(library),both)
  // Such a preset cannot be changed, and its record stays.
  for(const [target,record] of [[library,first],[library,second],[browserLibrary(folder(root)),first]]){
    const bytes=await readFile(file(root,record))
    await assert.rejects(target.rename('hand',record.id,'Changed'),{status:403})
    await assert.rejects(target.remove('hand',record.id),{status:403})
    assert.deepEqual(await readFile(file(root,record)),bytes)
  }
})

test('a record moved back out of removed is listed again',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  for(const target of [library,browserLibrary(folder(root))]){
    const record=preset()
    await target.create('hand',record)
    await target.remove('hand',record.id)
    await rename(file(root,record,true),file(root,record))
    assert((await target.list('hand')).some(row=>row.id===record.id))
    await target.rename('hand',record.id,'Restored')
  }
})

test('a file in place of Library is refused and left alone',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  await writeFile(join(root,'Library'),'mine')
  for(const target of [library,browserLibrary(folder(root))]){
    await assert.rejects(target.list('hand'),{status:403})
    await assert.rejects(target.create('hand',preset()),{status:403})
  }
  assert.equal(await readFile(join(root,'Library'),'utf8'),'mine')
})

test('a FIFO in place of a record does not hang',{skip:process.platform==='win32',timeout:10000},async t=>{
  const root=await temporary(t),{library}=await serve(t,root),good=preset(),pipe=preset()
  await put(root,good)
  await promisify(execFile)('mkfifo',[file(root,pipe)])
  assert.deepEqual(await library.list('hand'),[good])
  await assert.rejects(library.rename('hand',pipe.id,'Changed'),{status:403})
})

test('rename keeps unknown fields, and a delete keeps a complete copy which wins',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  for(const target of [library,browserLibrary(folder(root))]){
    const record=preset({later:{kept:true}})
    await put(root,record)
    await target.rename('hand',record.id,'  Renamed ')
    const saved=JSON.parse(await readFile(file(root,record),'utf8'))
    assert.deepEqual({...saved,updated:0},{...record,name:'Renamed',updated:0})
    assert(saved.updated>record.updated)
    await target.remove('hand',record.id)
    assert.deepEqual(JSON.parse(await readFile(file(root,record,true),'utf8')),saved)
    await assert.rejects(stat(file(root,record)),{code:'ENOENT'})
    // Repeated, and finished after it stopped half way.
    await target.remove('hand',record.id)
    await put(root,record,saved)
    assert(!(await target.list('hand')).some(row=>row.id===record.id))
    await assert.rejects(target.create('hand',record),{status:410})
    await assert.rejects(target.rename('hand',record.id,'Back'),{status:410})
    await target.remove('hand',record.id)
    await assert.rejects(stat(file(root,record)),{code:'ENOENT'})
    await assert.rejects(target.remove('hand',crypto.randomUUID()),{status:404})
    // An empty copy, as a crash may leave one, does not count.
    const other=preset()
    await put(root,other)
    await put(root,other,'',true)
    assert((await target.list('hand')).some(row=>row.id===other.id))
    await target.remove('hand',other.id)
    assert.deepEqual(JSON.parse(await readFile(file(root,other,true),'utf8')),other)
  }
})

test('a missing disk is an error, never an empty library or a new folder elsewhere',async t=>{
  const dir=await temporary(t)
  await symlink(join(dir,'unplugged'),join(dir,'link'))
  await writeFile(join(dir,'plain'),'')
  for(const root of [join(dir,'link'),join(dir,'link','Projects'),join(dir,'plain','Projects')]){
    const {library}=await serve(t,root)
    await assert.rejects(library.list('hand'),{status:503,message:/not available/})
    await assert.rejects(library.create('hand',preset()),{status:503})
  }
  await assert.rejects(stat(join(dir,'unplugged')),{code:'ENOENT'})
  const root=join(dir,'Projects'),{library}=await serve(t,root)
  await assert.rejects(library.list('hand'),{status:503})
  await assert.rejects(library.create('hand',preset()),{status:503})
  await assert.rejects(stat(root),{code:'ENOENT'})
  await mkdir(root)
  assert.deepEqual(await library.list('hand'),[])
  assert.deepEqual(await readdir(root),[])
  assert.deepEqual(await browserLibrary(folder(root)).list('hand'),[])
  await rename(root,join(dir,'Original'))
  await mkdir(root)
  await assert.rejects(library.list('hand'),{status:503})
  await assert.rejects(library.create('hand',preset()),{status:503})
  assert.deepEqual(await readdir(root),[])
})

test('a folder which disappears during a save is not created again',async t=>{
  const dir=await temporary(t),root=join(dir,'Disk','Projects'),{origin}=await serve(t,root)
  await mkdir(root,{recursive:true})
  const record=preset(),bytes=text(record)
  const req=httpRequest(origin+route+'/library?kind=hand&id='+record.id,{method:'POST',
    headers:{origin,'x-humanoit':'projects','content-type':'application/octet-stream','content-length':bytes.length}})
  const answered=once(req,'response')
  req.write(bytes.slice(0,10))
  await rm(join(dir,'Disk'),{recursive:true})
  req.end(bytes.slice(10))
  const [res]=await answered
  res.resume()
  assert.equal(res.statusCode,503)
  assert.deepEqual(await readdir(dir),[])
})

test('a browser folder whose disk is gone is not empty',async t=>{
  const root=await temporary(t),flags={},library=browserLibrary(folder(root,flags))
  await put(root,preset())
  flags.gone=true
  await assert.rejects(library.list('hand'),{status:503})
  await assert.rejects(library.create('hand',preset()),{status:503})
  Object.assign(flags,{gone:false,unreadable:true})
  await assert.rejects(library.list('hand'),{status:503})
})

test('a failed write leaves no temporary or empty file',async t=>{
  const root=await temporary(t),flags={full:true}
  await assert.rejects(browserLibrary(folder(root,flags)).create('hand',preset()),{status:507})
  assert.deepEqual(await readdir(join(root,'Library','hand')),[])
  if(process.platform==='win32'||process.getuid?.()===0)return
  const {library}=await serve(t,root),dir=join(root,'Library','hand')
  await chmod(dir,0o500)
  try{await assert.rejects(library.create('hand',preset()),{status:500})}
  finally{await chmod(dir,0o700)}
  assert.deepEqual(await readdir(dir),[])
})

test('damaged and newer records are left alone and hide no neighbours',async t=>{
  const root=await temporary(t),{library}=await serve(t,root)
  const good=preset(),bad=[
    ['{'],[''],[{...preset(),name:' '}],[{...preset(),updated:-1}],[{...preset(),identity:[]}],
    [{...preset(),id:crypto.randomUUID()},preset()],[{...preset(),kind:'foot'},preset()],
    [{...preset(),note:'x'.repeat(recordLimit)}]
  ].map(([content,record])=>[record??(content.id?content:preset()),content])
  const newer=preset({format:2})
  await put(root,good)
  for(const [record,content] of [...bad,[newer,newer]])await put(root,{...record,kind:'hand'},content)
  const all=async()=>Object.fromEntries(await Promise.all((await readdir(join(root,'Library','hand'),{withFileTypes:true}))
    .filter(e=>e.isFile()).map(async e=>[e.name,await readFile(join(root,'Library','hand',e.name),'utf8')])))
  const before=await all()
  for(const target of [library,browserLibrary(folder(root))]){
    assert.deepEqual(await target.list('hand'),[good])
    await assert.rejects(target.rename('hand',newer.id,'Changed'),{status:409,message:/newer/})
    await assert.rejects(target.remove('hand',newer.id),{status:409,message:/newer/})
    await assert.rejects(target.create('hand',{...newer,format:1}),{status:409})
    assert.deepEqual(await all(),before)
    // A refused delete creates nothing.
    await assert.rejects(stat(join(root,'Library','hand','removed')),{code:'ENOENT'})
  }
  assert.deepEqual(parseRecord(text(newer),'hand',newer.id),{newer:true})
})

test('competing saves of different identities never replace the first published record',async t=>{
  const root=await temporary(t),a=(await serve(t,root)).library,b=(await serve(t,root)).library
  const one=preset(),two={...one,identity:{version:1,other:true}}
  const results=await Promise.allSettled([a.create('hand',one),b.create('hand',two)])
  const winner=results.findIndex(result=>result.status==='fulfilled')
  assert.notEqual(winner,-1)
  assert.equal(results[1-winner].reason.status,409)
  assert.deepEqual(await a.list('hand'),[[one,two][winner]])
})

test('a delete wins over renames from another server',async t=>{
  const root=await temporary(t),a=(await serve(t,root)).library,b=(await serve(t,root)).library
  for(let round=0;round<30;round++){
    const record=preset()
    await a.create('hand',record)
    const results=await Promise.allSettled([a.rename('hand',record.id,'A'),b.remove('hand',record.id),a.rename('hand',record.id,'B')])
    assert.equal(results[1].status,'fulfilled')
    assert.deepEqual(await b.list('hand'),[])
    await assert.rejects(a.create('hand',record),{status:410})
  }
  const record=preset()
  await a.create('hand',record)
  await Promise.all([a.rename('hand',record.id,'First'),b.rename('hand',record.id,'Second'),a.rename('hand',record.id,'Third')])
  const [saved]=await a.list('hand')
  assert(['First','Second','Third'].includes(saved.name))
  // One whole record and no temporary file.
  assert.deepEqual((await readdir(join(root,'Library','hand'))).filter(name=>name!=='removed'),[record.id+'.json'])
})

test('no level of the library may be a link',async t=>{
  const dir=await temporary(t),outside=join(dir,'Outside')
  await mkdir(outside)
  for(const parts of [[],['Library'],['Library','hand'],['Library','hand','removed']]){
    const root=join(dir,'Root'+parts.length),path=join(root,...parts)
    await mkdir(join(path,'..'),{recursive:true})
    await symlink(outside,path)
    const {library}=await serve(t,root),record=preset()
    await assert.rejects(library.create('hand',record),{status:403})
    await assert.rejects(library.remove('hand',record.id),{status:403})
    if(parts.length<4)await assert.rejects(library.list('hand'),{status:403})
  }
  assert.deepEqual(await readdir(outside),[])
  const root=join(dir,'Files'),{library}=await serve(t,root),record=preset()
  await mkdir(join(root,'Library','hand'),{recursive:true})
  await writeFile(join(outside,'record.json'),JSON.stringify(record))
  await symlink(join(outside,'record.json'),file(root,record))
  assert.deepEqual(await library.list('hand'),[])
  await assert.rejects(library.rename('hand',record.id,'Changed'),{status:403})
  assert((await lstat(file(root,record))).isSymbolicLink())
})

test('the route refuses foreign and malformed requests',async t=>{
  const root=await temporary(t),{call}=await serve(t,root),record=preset()
  const post=(query,body=text(record),headers)=>call(query,{method:'POST',body,headers})
  const at='?kind=hand&id='+record.id
  assert.equal((await call('?kind=hand',{headers:{'x-humanoit':''}})).status,403)
  assert.equal((await post(at,undefined,{origin:'https://other.test'})).status,403)
  assert.equal((await call(at,{method:'DELETE'})).status,405)
  assert.equal((await post(at,undefined,{'content-type':'application/json'})).status,400)
  assert.equal((await post(at,text({...record,note:'x'.repeat(recordLimit)}))).status,413)
  assert.equal((await post(at,text('{'))).status,400)
  assert.equal((await post(at,text({...record,id:crypto.randomUUID()}))).status,400)
  for(const query of ['','?kind=hair','?kind=..','?kind=hand%2F..'])assert.equal((await call(query)).status,400)
  for(const id of ['','..','../../x','0'.repeat(36),record.id.toUpperCase()])
    assert.equal((await post('?kind=hand&id='+encodeURIComponent(id))).status,400)
  await post(at)
  assert.equal((await post(at+'&rename=1',text({name:' '}))).status,400)
  assert.deepEqual(await readdir(join(root,'Library','hand')),[record.id+'.json'])
})

const outfit=()=>preset({kind:'outfit',name:'Friday'})
const archive=name=>zipSync({'project.json':strToU8(JSON.stringify({preset:'neutral',name}))},{mtime:'2026-01-01'})
const dataFile=(root,record)=>join(root,'Library','outfit',record.id+'.humanoit')
const byId=records=>[...records].sort((a,b)=>a.id.localeCompare(b.id))
const bytesOf=async read=>new Uint8Array(await read)

test('an outfit keeps its data and record between the server and a browser folder',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),browser=browserLibrary(folder(root))
  const first=outfit(),second=outfit(),data=archive('Friday')
  await library.write('outfit',first.id,data)
  assert.deepEqual(await library.list('outfit'),[])
  assert.deepEqual(await browser.list('outfit'),[])
  await library.create('outfit',first)
  await browser.write('outfit',second.id,data)
  await browser.create('outfit',second)
  for(const target of [library,browser]){
    assert.deepEqual(byId(await target.list('outfit')),byId([first,second]))
    for(const {id} of [first,second])assert.deepEqual(await bytesOf(target.read('outfit',id)),data)
  }
  // The list does not read the data.
  await rm(dataFile(root,first))
  await mkdir(dataFile(root,first))
  for(const target of [library,browser]){
    assert.equal((await target.list('outfit')).length,2)
    await assert.rejects(target.read('outfit',first.id),{status:403})
  }
})

test('an outfit record needs its data, and data is written once',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),browser=browserLibrary(folder(root))
  const data=archive('one'),missing={status:404,message:/file of this outfit is missing/}
  for(const target of [library,browser]){
    const record=outfit()
    await assert.rejects(target.create('outfit',record),missing)
    await assert.rejects(target.read('outfit',record.id),missing)
    await mkdir(join(root,'Library','outfit'),{recursive:true})
    await writeFile(dataFile(root,record),'')
    await assert.rejects(target.create('outfit',record),missing)
    await assert.rejects(target.read('outfit',record.id),missing)
    await assert.rejects(stat(file(root,record)),{code:'ENOENT'})
    await rm(dataFile(root,record))
    await target.write('outfit',record.id,data)
    await target.write('outfit',record.id,data)
    await assert.rejects(target.write('outfit',record.id,archive('two')),{status:409})
    assert.deepEqual(new Uint8Array(await readFile(dataFile(root,record))),data)
  }
})

test('invalid, oversized and linked outfit data is refused',async t=>{
  const dir=await temporary(t),root=join(dir,'Projects')
  await mkdir(join(root,'Library','outfit'),{recursive:true})
  const {library,call}=await serve(t,root),browser=browserLibrary(folder(root)),record=outfit()
  await assert.rejects(library.write('outfit',record.id,text('not an archive')),{status:400})
  await assert.rejects(library.write('outfit',record.id,new Uint8Array(dataLimit+1)),{status:413})
  await assert.rejects(browser.write('outfit',record.id,new Uint8Array(dataLimit+1)),{status:413})
  assert.deepEqual(await readdir(join(root,'Library','outfit')),[])
  await writeFile(dataFile(root,record),'')
  await truncate(dataFile(root,record),dataLimit+1)
  for(const target of [library,browser])await assert.rejects(target.read('outfit',record.id),{status:413})
  await rm(dataFile(root,record))
  await writeFile(join(dir,'Outside'),archive('outside'))
  await symlink(join(dir,'Outside'),dataFile(root,record))
  await assert.rejects(library.read('outfit',record.id),{status:403})
  await assert.rejects(library.write('outfit',record.id,archive('mine')),{status:403})
  await assert.rejects(library.create('outfit',record),{status:404})
  assert.deepEqual(new Uint8Array(await readFile(join(dir,'Outside'))),archive('outside'))

  const hand=preset(),at='?kind=outfit&id='+record.id+'&data=1'
  for(const query of ['?kind=hand&id='+hand.id+'&data=1',at+'&rename=1',at+'&remove=1',at+'&updated=1',
    '?kind=outfit&data=1','?kind=outfit&id=x&data=1',at+'0']){
    assert.equal((await call(query)).status,400,query)
    assert.equal((await call(query,{method:'POST',body:archive('one')})).status,400,query)
  }
})

test('deleting an outfit keeps its data, and a missing file is not a missing disk',async t=>{
  const dir=await temporary(t),root=join(dir,'Projects')
  await mkdir(root)
  const {library}=await serve(t,root),flags={},browser=browserLibrary(folder(root,flags))
  const record=outfit(),data=archive('one')
  await library.write('outfit',record.id,data)
  await library.create('outfit',record)
  await library.remove('outfit',record.id)
  assert.deepEqual(await library.list('outfit'),[])
  assert.deepEqual(new Uint8Array(await readFile(dataFile(root,record))),data)
  for(const target of [library,browser])await assert.rejects(target.write('outfit',record.id,data),{status:410})
  await rename(file(root,record,true),file(root,record))
  assert.deepEqual(await library.list('outfit'),[record])
  assert.deepEqual(await bytesOf(library.read('outfit',record.id)),data)
  await rm(dataFile(root,record))
  for(const target of [library,browser])await assert.rejects(target.read('outfit',record.id),{status:404})
  flags.gone=true
  await assert.rejects(browser.read('outfit',record.id),{status:503})
  await rename(root,join(dir,'Unplugged'))
  await assert.rejects(library.read('outfit',record.id),{status:503})
  await assert.rejects(library.write('outfit',record.id,data),{status:503})
})

test('the data of an outfit is served only while it is in the library',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),data=archive('one')
  const gone={status:404,message:/no longer in your library/}
  for(const target of [library,browserLibrary(folder(root))]){
    const record=outfit(),refused=()=>assert.rejects(target.read('outfit',record.id),gone)
    const served=async()=>assert.deepEqual(await bytesOf(target.read('outfit',record.id)),data)
    await target.write('outfit',record.id,data)
    await refused()
    await target.create('outfit',record)
    await served()
    await target.remove('outfit',record.id)
    await refused()
    assert.deepEqual(new Uint8Array(await readFile(dataFile(root,record))),data)
    await rename(file(root,record,true),file(root,record))
    await served()
    // A delete which stopped half way.
    await put(root,record,record,true)
    await refused()
  }
})

// A saved outfit on disk, without a request.
async function putOutfit(root,record,data=archive('one')){
  await put(root,record)
  await writeFile(dataFile(root,record),data)
}

test('a damaged or newer outfit record is not reported as deleted',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),record=outfit()
  await putOutfit(root,record)
  for(const [content,message] of [['{',/damaged/],[{...record,format:2},/newer/]]){
    await put(root,record,content)
    for(const target of [library,browserLibrary(folder(root))])
      await assert.rejects(target.read('outfit',record.id),{status:409,message})
  }
})

test('a folder or a link in removed does not stop an outfit',async t=>{
  const root=await temporary(t),{library}=await serve(t,root),record=outfit(),data=archive('one')
  await putOutfit(root,record,data)
  await mkdir(file(root,record,true),{recursive:true})
  for(const target of [library,browserLibrary(folder(root))])
    assert.deepEqual(await bytesOf(target.read('outfit',record.id)),data)
  await rm(file(root,record,true),{recursive:true})
  await symlink(join(root,'nowhere'),file(root,record,true))
  assert.deepEqual(await bytesOf(library.read('outfit',record.id)),data)
})

const noLocks=process.platform==='win32'||process.getuid?.()===0

test('an unreadable copy of one outfit does not stop another',{skip:noLocks},async t=>{
  const root=await temporary(t),{library}=await serve(t,root),good=outfit(),broken=outfit(),data=archive('one')
  await putOutfit(root,good,data)
  await putOutfit(root,broken)
  await put(root,broken,broken,true)
  await chmod(file(root,broken,true),0)
  for(const target of [library,browserLibrary(folder(root))])
    assert.deepEqual(await bytesOf(target.read('outfit',good.id)),data)
})

test('a locked outfit record is not reported as deleted',{skip:noLocks},async t=>{
  const root=await temporary(t),{library}=await serve(t,root),record=outfit()
  await putOutfit(root,record)
  await chmod(file(root,record),0)
  await assert.rejects(library.read('outfit',record.id),{status:500,message:/Could not access/})
  await assert.rejects(browserLibrary(folder(root)).read('outfit',record.id),{code:'EACCES'})
})

test('only a lost answer is repeated, once',async()=>{
  let calls=0
  const lost=()=>Error('Lost.')
  assert.equal(await repeatLost(async()=>{if(!calls++)throw lost();return 'saved'}),'saved')
  assert.equal(calls,2)
  for(const [send,reconnect,expected,count] of [
    [()=>{throw lost()},undefined,/^Error: Lost\. Check My presets before saving again\.$/,2],
    [()=>{throw lost()},async()=>false,/Check My presets/,1],
    [()=>{throw Object.assign(Error('Full.'),{status:507})},undefined,/^Error: Full\.$/,1]
  ]){
    calls=0
    await assert.rejects(repeatLost(async()=>{calls++;send()},reconnect),expected)
    assert.equal(calls,count)
  }
})
