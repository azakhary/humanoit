import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {gnm} from '../../src/gnm/engine.js'

// The website answered that the GNM body was not installed and never asked Companion, which had it.
test('the website takes the GNM body from Companion once, and pages and workers keep it',async t=>{
  const body=Buffer.from('a small stand-in for the body'),pin={bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')}
  const {outputFiles:[{text}]}=await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {modelBytes} from './src/app/package-install.js'
      export {installCompanion} from './src/platform/companion.js'
      export {gnmBytes} from './src/gnm/pack.js'`},
    bundle:true,write:false,format:'esm',loader:{'.css':'empty'},
    define:{'import.meta.env':JSON.stringify({MODE:'web',HUMANOIT_WEB_LIBRARY:true,HUMANOIT_PROFILE_ONLY:true})},
    plugins:[{name:'stand-in',setup:({onLoad})=>onLoad({filter:/pack-files\.json$/},async({path})=>
      ({loader:'json',contents:JSON.stringify({...JSON.parse(await readFile(path)),[gnm.file]:pin})}))}]
  })
  const {caches,window}=globalThis,kept=new Map(),asked=[]
  t.after(()=>Object.assign(globalThis,{caches,window}))
  globalThis.window=globalThis
  globalThis.caches={open:async()=>({match:async key=>kept.get(key)?.clone(),put:async(key,value)=>{kept.set(key,value)},delete:async key=>kept.delete(key)})}
  const {modelBytes,installCompanion,gnmBytes}=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'))
  await assert.rejects(gnmBytes(),/site data/)
  installCompanion({connected:true,enabled:()=>true,ensure:async()=>true,services:{packages:{gnm:true}},request:async(_,url)=>{
    asked.push(url.split('/').at(-1))
    return url.endsWith('/gnm')?new Response(body):Response.json({present:[gnm.file],installed:['gnm']})
  }})
  assert.deepEqual(Buffer.from(await modelBytes('gnm')),body)
  assert.deepEqual(asked,['packages','gnm'])
  installCompanion(undefined)
  assert.deepEqual(Buffer.from(await modelBytes('gnm')),body)
  assert.deepEqual(Buffer.from(await gnmBytes()),body)
})
