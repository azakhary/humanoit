import {test} from 'node:test'
import assert from 'node:assert/strict'
import {added} from '../../src/app/bodies.js'
import {stateFor} from '../../src/app/runtime.js'
import {captureFeet} from '../../src/extremities/foot-presets.js'
import {smallPage} from './small-page.mjs'

// A MetaHuman loaded the study of every added body and depended on it, and a study that failed once
// counted as loaded, so that its feet stayed bare until the page was opened again.
test('the Footsie 2 study asks for the fitted feet of the body it is put on alone, and again after an error',async t=>{
  const footsie=globalThis.footsie={identity:captureFeet(stateFor(undefined,'epic')),asked:[],files:false}
  added.guest={}
  t.after(()=>{delete globalThis.footsie;delete added.guest})
  smallPage(t,{
    '/platform/footsie.js':'export const footsieBytes=async()=>new ArrayBuffer(0),footBinding=async()=>({}),footsieJSON=async()=>structuredClone(footsie.identity)',
    '/extremities/foot-residual.js':'export const installFootResidual=()=>{}',
    '/extremities/foot-complexion.js':'export const installFootComplexion=()=>{}',
    './body-code.js':'export const bodyCode=async engine=>({loadFootStudy(){footsie.asked.push(engine);if(!footsie.files)throw Error("Not fitted.")}})'
  })
  const {loadFootProfile}=await import('../../src/app/footsie-profile.js')
  assert.ok((await loadFootProfile('epic')).identity)
  assert.deepEqual(footsie.asked,[])
  await assert.rejects(loadFootProfile('guest'),/Not fitted/)
  footsie.files=true
  await loadFootProfile('guest')
  await loadFootProfile('guest')
  assert.deepEqual(footsie.asked,['guest','guest'])
})
