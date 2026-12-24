import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync,readFileSync} from 'node:fs'
import {copyFile,mkdir,mkdtemp,readdir,rm,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join,posix} from 'node:path'
import {setTimeout} from 'node:timers/promises'
import {addonPath} from '../../services/addon-path.mjs'
import {managed,modelRoute,packageBase} from '../../services/package-catalog.mjs'
import {packageHandler} from '../../services/package-service.mjs'
import {gnm} from '../../src/gnm/engine.js'

// The packaged Companion copies a written list of files, so a new import that
// is missing from the list stops it at startup.
test('the Companion file list holds everything its package services import',async()=>{
  const build=readFileSync('companion/build.mjs','utf8'),{copied,entries,bundled}=await import('../../'+gnm.companion)
  const listed=file=>[...copied,...entries,...bundled].includes(file)||build.includes("'"+file+"'")
  for(const file of ['services/package-catalog.mjs','services/package-service.mjs','src/app/bodies.js','src/gnm/engine.js','services/gnm-install.mjs','services/gnm-worker.mjs','services/gnm-convert.mjs','services/gnm-landmarks.mjs','services/gnm-people.mjs']){
    assert.ok(listed(file),file)
    // The entry of a body loads the body itself in the editor alone.
    const imports=file==='src/gnm/engine.js'?/from '(\.[^']+)'/g:/'(\.[^']+\.(?:m?js|json))'/g
    for(const [,path] of readFileSync(file,'utf8').matchAll(imports)){
      const target=posix.join(posix.dirname(file),path)
      assert.ok(listed(target),file+' imports '+target)
    }
  }
})

// The package service of a computer with nothing but this pack, and downloads of its own.
async function packageServer(t,download,pack){
  const root=await mkdtemp(join(tmpdir(),'humanoit-gnm-')),asked=[]
  const handler=packageHandler({root,pack:pack??root,download:(path,item)=>{asked.push(item.url);return download(path,item)}})
  const server=createServer((req,res)=>handler(req,res,()=>res.writeHead(404).end()))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{server.close();server.closeAllConnections();await rm(root,{recursive:true,force:true})})
  const origin='http://127.0.0.1:'+server.address().port
  const install=async(id,signal)=>{
    const reply=await fetch(origin+modelRoute(id),{method:'POST',signal,headers:{origin,'X-Humanoit':managed[id].revision}})
    return JSON.parse((await reply.text()).trim().split('\n').at(-1))
  }
  const installed=async id=>(await (await fetch(origin+packageBase)).json()).installed.includes(id)
  return {root,origin,asked,install,installed}
}
// Installs photo fitting with these files in place of the publisher's.
async function installFitting(t,pack,content){
  const {root,asked,install,installed}=await packageServer(t,path=>writeFile(path,content),pack)
  const {error}=await install('gnmFace')
  return {error,asked,left:await readdir(root),installed:await installed('gnmFace')}
}
test('photo fitting without a GNM body says what is missing before it downloads anything',async t=>{
  const {error,asked,left,installed}=await installFitting(t)
  assert.match(error,/GNM body/)
  assert.deepEqual([asked,left,installed],[[],[],false])
})
const body=addonPath('body/gnm.bin')
test('photo fitting made from damaged files is not mounted and leaves nothing behind',{skip:!existsSync(body)&&'The GNM body is not installed.'},async t=>{
  // A folder with the body alone, as the installed one may already hold photo fitting.
  const pack=await mkdtemp(join(tmpdir(),'humanoit-gnm-body-'))
  t.after(()=>rm(pack,{recursive:true,force:true}))
  await mkdir(join(pack,'Addons/body'),{recursive:true})
  await copyFile(body,join(pack,'Addons/body/gnm.bin'))
  const {error,asked,left,installed}=await installFitting(t,pack,'damaged')
  assert.match(error,/download and verify/)
  assert.equal(asked.length,4)
  assert.deepEqual([left,installed],[[],false])
})

// HUMANOIT_GNM_SOURCES names a folder with the five files of services/gnm-source.mjs. The digests of
// both packages are pinned, so a converter that gives other bytes fails here before it does for a user.
const sources=process.env.HUMANOIT_GNM_SOURCES
test('both packages are made from the files of Google while the server keeps answering',{skip:!sources&&'HUMANOIT_GNM_SOURCES is not set.'},async t=>{
  const {root,origin,asked,install,installed}=await packageServer(t,(path,{url})=>copyFile(join(sources,url.split('/').at(-1)),path))
  const cancel=new AbortController(),cancelled=install('gnm',cancel.signal)
  while(asked.length<2)await setTimeout(20)
  await setTimeout(1500)
  cancel.abort()
  await assert.rejects(cancelled,{name:'AbortError'})
  let silence=0,working=true,reply
  const watch=(async()=>{
    while(working){
      const start=Date.now()
      await fetch(origin+'/')
      silence=Math.max(silence,Date.now()-start)
      await setTimeout(200)
    }
  })()
  while((reply=await install('gnm')).error?.startsWith('Already'))await setTimeout(100)
  assert.equal(reply.verified,true,reply.error)
  assert.equal(asked.length,2,'the finished downloads were fetched again')
  assert.equal((await install('gnmFace')).verified,true)
  working=false
  await watch
  // The website gives a status check this long.
  assert.ok(silence<2500,'the server said nothing for '+silence+' ms')
  assert.ok(await installed('gnmFace'))
  assert.deepEqual((await readdir(root)).sort(),['gnm-face.bin','gnm.bin'])
})
