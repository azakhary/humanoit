import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {installLibrary} from '../../scripts/local-setup.mjs'
import {firstFree,fingerprint,heapMB,keepAlive,portFree,refresh} from '../../scripts/launch.mjs'
import {writeRoutes} from '../../scripts/server-data.mjs'
import {watchContext,webglProblem} from '../../src/app/webgl.js'

test('the build fingerprint follows edits, new files and deletions',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'humanoit-launch-'))
  t.after(()=>rm(dir,{recursive:true}))
  await mkdir(join(dir,'src'))
  await writeFile(join(dir,'src/a.js'),'one')
  const read=()=>fingerprint(dir,['src','missing.html'])
  const first=await read()
  assert.equal(await read(),first)
  await writeFile(join(dir,'src/a.js'),'changed')
  const second=await read()
  assert.notEqual(second,first)
  await writeFile(join(dir,'src/b.js'),'')
  assert.notEqual(await read(),second)
  await rm(join(dir,'src/b.js'))
  assert.equal(await read(),second)
})

test('the build heap stays between 3 and 5 GB',()=>{
  assert.equal(heapMB(4*2**30),3072)
  assert.equal(heapMB(64*2**30),5120)
})

test('the server restarts after a crash and stops after repeated failures',async()=>{
  const quiet={wait:0,log(){}}
  const codes=[1,1,0]
  assert.equal(await keepAlive(async()=>codes.shift(),quiet),0)
  assert.equal(codes.length,0)
  let starts=0
  assert.equal(await keepAlive(async()=>{starts++;return 7},{...quiet,limit:3}),7)
  assert.equal(starts,3)
  assert.equal(await keepAlive(async()=>null,quiet),0,'Ctrl+C is not a crash')
})

test('restart messages name the part that stopped',async()=>{
  const lines=[]
  await keepAlive(async()=>1,{wait:0,limit:2,name:'Companion',log:line=>lines.push(line)})
  assert.ok(lines.length&&lines.every(line=>line.includes('Companion')),lines.join())
})

test('a crash after a long run does not count toward the limit',async()=>{
  let clock=0,starts=0
  const code=await keepAlive(async()=>{clock+=60000;return ++starts<9?1:0},{wait:0,log(){},now:()=>clock,limit:3})
  assert.equal(code,0)
  assert.equal(starts,9)
})

test('missing or throwing WebGL is reported before loading',()=>{
  assert.equal(webglProblem(()=>({getContext:()=>null})),'missing')
  assert.equal(webglProblem(()=>({getContext(){throw Error('blocked')}})),'missing')
  let released=false
  const gl={getExtension:()=>({loseContext(){released=true}})}
  assert.equal(webglProblem(()=>({getContext:()=>gl})),null)
  assert.ok(released)
})

test('a lost graphics context waits for recovery, then reports failure',async()=>{
  const canvas=new EventTarget(),calls=[]
  const hooks=Object.fromEntries(['lost','restored','failed'].map(name=>[name,()=>calls.push(name)]))
  watchContext(canvas,{...hooks,timeout:15})
  const lost=new Event('webglcontextlost',{cancelable:true})
  canvas.dispatchEvent(lost)
  assert.ok(lost.defaultPrevented,'the browser only restores when the event is prevented')
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  await new Promise(r=>setTimeout(r,30))
  assert.deepEqual(calls,['lost','restored'])
  canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}))
  await new Promise(r=>setTimeout(r,30))
  assert.deepEqual(calls,['lost','restored','lost','failed'])
})

test('a failed build keeps the last working version and is retried',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'humanoit-stamp-')),stamp=join(dir,'stamp')
  t.after(()=>rm(dir,{recursive:true}))
  let code=1,builds=0
  const go=(extra={})=>refresh({name:'pages',now:'v1',stamp,built:true,log:{log(){},error(){}},build:async()=>{builds++;return code},...extra})
  assert.equal(await go(),0,'the previous version opens')
  assert.equal(await go({built:false}),1,'nothing to open')
  code=0
  assert.equal(await go(),0)
  assert.equal(await readFile(stamp,'utf8'),'v1')
  assert.equal(await go(),0)
  assert.equal(builds,3,'an unchanged site is not rebuilt')
  code=null
  assert.equal(await go({now:'v2'}),null,'Ctrl+C stops')
})

test('library setup verifies files, keeps good ones and reports the rest',async t=>{
  const home=await mkdtemp(join(tmpdir(),'humanoit-library-'))
  t.after(()=>rm(home,{recursive:true}))
  const pin=text=>({bytes:text.length,sha256:createHash('sha256').update(text).digest('hex')})
  const good=pin('good'),bad=pin('expected'),requests=[]
  const objects=new Map([['library/a',good],['library/b',bad]])
  const request=async url=>{requests.push(url);return new Response(url.endsWith(good.sha256)?'good':'tampered')}
  const go=()=>installLibrary({home,source:'https://example.test/character',objects,request,log(){}})
  assert.equal((await go()).length,1)
  assert.deepEqual(await readdir(join(home,'PrivateAssets/Library')),[good.sha256])
  assert.ok(requests.every(url=>url.startsWith('https://example.test/library/')))
  await go()
  assert.equal(requests.filter(url=>url.endsWith(good.sha256)).length,1)
})

test('the first free port from 3000 is used',async()=>{
  const busy=new Set([3000,3001])
  assert.equal(await firstFree(3000,10,async port=>!busy.has(port)),3002)
  await assert.rejects(firstFree(3000,2,async()=>false),/3000 to 3001/)
  const other=createServer().listen(0,'127.0.0.1')
  await once(other,'listening')
  const {port}=other.address()
  assert.equal(await portFree(port),false)
  await new Promise(resolve=>other.close(resolve))
  assert.equal(await portFree(port),true)
})

test('backend files are stored by hash and stale ones are removed',async t=>{
  const out=await mkdtemp(join(tmpdir(),'humanoit-routes-'))
  t.after(()=>rm(out,{recursive:true}))
  const pin={bytes:1,sha256:'b'.repeat(64),title:'Hidden'}
  await writeRoutes(out,new Map([['/character/a',Buffer.from('one')]]),new Map([['library/x',pin]]))
  await writeRoutes(out,new Map([['/character/a',Buffer.from('two')]]),new Map([['library/x',pin]]))
  const {routes,library}=JSON.parse(await readFile(join(out,'routes.json'),'utf8'))
  const [name]=await readdir(join(out,'objects'))
  assert.deepEqual([(await readdir(join(out,'objects'))).length,routes['/character/a'].sha256],[1,name])
  assert.equal(await readFile(join(out,'objects',name),'utf8'),'two')
  assert.deepEqual(library['library/x'],{bytes:1,sha256:pin.sha256})
})
