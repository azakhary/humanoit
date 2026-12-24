import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout} from 'node:timers/promises'
import {added} from '../../src/app/bodies.js'
import {characterPackages} from '../../services/character-catalog.mjs'
import {smallPage} from './small-page.mjs'

// Whoever sets up a MetaHuman would download the files of every other body with it.
test('the setup of the MetaHuman files offers no package of an added body, and a body only its own',async t=>{
  const page=smallPage(t),{fetch}=globalThis
  added.guest={packages:{guest:{title:'Guest body',bytes:1,key:'Addons/body/momentum.fmr',onDemand:true}}}
  t.after(()=>{globalThis.fetch=fetch;delete added.guest})
  globalThis.fetch=async()=>Response.json({present:[],installed:[]})
  const {characterSetup}=await import('../../src/app/character-setup.js')
  const offered=async options=>{
    const done=characterSetup(options)
    await setTimeout(0)
    const [dialog]=page.body.children,list=dialog.find(el=>el.className==='character-options')
    while(!list.children.length)await setTimeout(5)
    dialog.onclose()
    await done
    page.body.replaceChildren()
    return list.children.map(row=>row.children[0].text)
  }
  const own=Object.values(added).flatMap(({packages})=>Object.entries(packages))
  const files=await offered({startup:true})
  for(const {title} of Object.values(characterPackages))assert.ok(files.includes(title),title)
  for(const [,{title}] of own)assert.ok(!files.includes(title),title)
  for(const [addon,{title}] of own)assert.deepEqual(await offered({addon}),[title])
})
