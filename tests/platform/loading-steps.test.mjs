import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {steps,stepText,projectSteps,startupSteps,saveSteps,exportSteps} from '../../src/app/loading-steps.js'
import {translate,useLocale} from '../../src/app/i18n/engine.js'
import {locales} from '../../src/app/i18n/locales.js'

test('both entry pages start at the first real step before modules load',async()=>{
  const status={},bar={}
  const advance=steps(status,startupSteps,bar)
  for(const entry of ['index','editor']){
    const html=await readFile(new URL('../../'+entry+'.html',import.meta.url),'utf8')
    assert.ok(html.includes('max="'+bar.max+'" value="0"'))
    assert.ok(html.includes('>'+status.textContent+'</span>'))
  }
  assert.equal(advance.current,'workspace')
  for(const [i,key] of Object.keys(startupSteps).entries()){
    await advance(key)
    assert.equal(bar.value,i)
    assert.equal(status.textContent,stepText(i+1,9,startupSteps[key]))
  }
})

test('a more specific action keeps the foreground stage number and total',()=>{
  const status={}
  const show=steps(status,projectSteps())
  show('render','Compiling hand and foot skin…')
  assert.equal(status.textContent,'5/6 · Compiling hand and foot skin…')
  show('finish')
  assert.equal(status.textContent,'6/6 · Finishing setup…')
  const save=steps(status,saveSteps(true))
  save('snapshot','Applying skin materials…')
  assert.equal(status.textContent,'1/4 · Applying skin materials…')
  save('save')
  assert.equal(status.textContent,'4/4 · Saving project…')
})

test('counts exclude work that does not apply to this save or export',()=>{
  assert.deepEqual(Object.keys(saveSteps()),['snapshot','preview','save'])
  assert.deepEqual(Object.keys(saveSteps(true)),['snapshot','preview','pack','save'])
  assert.deepEqual(Object.keys(exportSteps('glb')),['prepare','build','save'])
  assert.deepEqual(Object.keys(exportSteps('faceMaps')),['prepare','face','pack','save'])
  assert.deepEqual(Object.keys(exportSteps('maps')),['prepare','face','body','pack','save'])
})

test('stage counters survive translation in every editor locale',async t=>{
  t.after(()=>useLocale())
  const labels=[startupSteps,saveSteps(),saveSteps(true),exportSteps('glb'),exportSteps('maps')]
  for(const locale of locales){
    const {catalog}=useLocale(await locale.load())
    for(const group of labels){
      const actions=Object.values(group)
      for(const [index,label] of actions.entries()){
        const text=stepText(index+1,actions.length,label)
        if(locale.id!=='en')assert.ok(catalog[label],locale.id+' '+label)
        assert.equal(translate(text),stepText(index+1,actions.length,catalog[label]??label))
      }
    }
  }
})
