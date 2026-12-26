import {test} from 'node:test'
import assert from 'node:assert/strict'
import {smallPage} from './small-page.mjs'

// The panel read the rig type when it was drawn, so a choice made in it built the other rig.
test('Build rig uses the rig type that is chosen in the open panel',async t=>{
  const built=[]
  smallPage(t,{'/rig/local.js':'export const buildRig=(ctx,mode)=>ctx.built.push(mode)'})
  const {rigPanel}=await import('../../src/app/rig-panel.js')
  const open=body=>{
    const ctx={s:{look:{}},body,built,open:new Map(),eyes:{still:run=>run()},task:(_,run)=>run()}
    return {panel:rigPanel(ctx),ctx}
  }
  const build=panel=>panel.find(el=>el.onclick&&el.text==='Build rig').onclick()
  const {panel}=open({}),choice=id=>panel.find(el=>el.attrs?.value===id)
  await build(panel)
  choice('joints').onchange();await build(panel)
  choice('shapes').onchange();await build(panel)
  assert.deepEqual(built.splice(0),['shapes','joints','shapes'])
  // A body without a facial skeleton offers one type.
  const other=open({assemble(){}})
  assert.equal(other.panel.find(el=>el.attrs?.value==='shapes'),undefined)
  await build(other.panel)
  assert.deepEqual(built,['joints'])
})
