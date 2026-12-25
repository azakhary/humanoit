import test from 'node:test'
import assert from 'node:assert/strict'
import {binary,withPage} from '../browser.mjs'

const skip=!binary&&'No Chrome or Chromium found. Set HUMANOIT_BROWSER.'
const code=`
  import './src/app/nixie/widgets.css'
  import './src/app/controls/theme.css'
  import {installSelects} from './src/app/controls/select.ts'
  import {openMenu,menuOpen,ownsKeys} from './src/app/controls/menu.ts'
  import {select,choose,pressed,icon} from './src/app/ui.ts'
  import {createAgent} from '@ui-sdk/web/agent'
  export {openMenu,menuOpen,ownsKeys,select,choose,pressed,icon}
  export const agent=createAgent()
  export const log=[]
  installSelects()
  document.body.append(select('Fabric',[['cotton','Cotton'],['denim','Denim'],['silk','Silk']],'cotton',v=>log.push(v)))
  let tabs
  const paint=id=>{for(const b of tabs.querySelectorAll('button'))pressed(b,b.closest('ui-toggle').value===id)}
  tabs=choose('Tools',['Fit','Material','Locked'],'Fit',id=>{log.push(id);if(id!=='Locked')paint(id)})
  document.body.append(tabs)
  const plain=document.createElement('div')
  plain.innerHTML='<label>Grouped<select><optgroup label="Warm"><option>Red</option></optgroup><optgroup label="Cool"><option disabled>Blue</option><option>Teal</option></optgroup></select></label>'
  document.body.append(plain)
`
const log=page=>page.evaluate(()=>app.log)
const fabric=page=>page.getByRole('combobox',{name:'Fabric'})
const value=page=>page.evaluate(()=>document.querySelector('[aria-label=Fabric]').value)

test('a dropdown lists every option and reports a click once',{skip},()=>withPage(code,async page=>{
  await fabric(page).click()
  assert.deepEqual(await page.getByRole('option').allTextContents(),['Cotton','Denim','Silk'])
  assert.ok((await page.getByRole('listbox').boundingBox()).height>70)
  await page.getByRole('option',{name:'Denim'}).click()
  assert.deepEqual(await log(page),['denim'])
  assert.equal(await value(page),'denim')
  assert.match(await fabric(page).textContent(),/Denim/)
}))

test('a dropdown works from the keyboard and returns focus',{skip},()=>withPage(code,async page=>{
  await page.evaluate(()=>{window.leaked=[];addEventListener('keydown',e=>leaked.push(e.key))})
  await fabric(page).focus()
  await page.keyboard.press('ArrowDown')
  await page.getByRole('listbox').waitFor()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  assert.deepEqual(await log(page),['silk'])
  assert.deepEqual(await page.evaluate(()=>leaked),[],'list keys must not reach viewport shortcuts')
  assert.equal(await fabric(page).evaluate(el=>el===document.activeElement),true)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await page.getByRole('listbox').waitFor({state:'hidden'})
  assert.equal(await value(page),'silk')
}))

test('changes made by a panel show in the dropdown',{skip},()=>withPage(code,async page=>{
  await page.evaluate(()=>{const s=document.querySelector('select[aria-label=Fabric]');s.add(new Option('Wool','wool'));s.value='wool'})
  await page.waitForFunction(()=>document.querySelector('ui-select button').textContent.includes('Wool'))
  await fabric(page).click()
  assert.equal(await page.getByRole('option').count(),4)
  assert.deepEqual(await log(page),[])
  await page.keyboard.press('Escape')
  await page.evaluate(()=>{document.querySelector('select[aria-label=Fabric]').disabled=true})
  await page.waitForFunction(()=>document.querySelector('ui-select button').disabled)
}))

test('option groups keep their labels and disabled options',{skip},()=>withPage(code,async page=>{
  await page.getByRole('combobox',{name:'Grouped'}).click()
  await page.getByRole('group',{name:'Cool'}).waitFor()
  assert.equal(await page.getByRole('option',{name:'Blue'}).getAttribute('aria-disabled'),'true')
  await page.getByRole('option',{name:'Teal'}).click()
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('select')].at(-1).value),'Teal')
}))

test('a dropdown inside a label never opens the hidden native list',{skip},()=>withPage(code,async page=>{
  await page.evaluate(()=>{window.hits=[];const s=[...document.querySelectorAll('select')].at(-1)
    for(const type of ['click','focus','mousedown'])s.addEventListener(type,()=>hits.push(type))})
  await page.getByRole('combobox',{name:'Grouped'}).click()
  await page.getByRole('option',{name:'Teal'}).click()
  await page.getByRole('listbox').waitFor({state:'hidden'})
  assert.deepEqual(await page.evaluate(()=>hits),[])
  await page.locator('label').click({position:{x:4,y:4}})
  await page.getByRole('listbox').waitFor()
  assert.deepEqual(await page.evaluate(()=>hits),[])
}))

test('a tab group moves with arrows and never shows a refused choice',{skip},()=>withPage(code,async page=>{
  const state=()=>page.locator('.choose button').evaluateAll(list=>list.map(b=>b.getAttribute('aria-pressed')))
  assert.deepEqual(await state(),['true','false','false'])
  await page.getByRole('button',{name:'Fit'}).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  assert.deepEqual(await state(),['false','true','false'])
  await page.getByRole('button',{name:'Locked'}).click()
  assert.deepEqual(await state(),['false','true','false'])
  assert.deepEqual(await log(page),['Material','Locked'])
}))

test('a menu runs its choice, closes and returns focus',{skip},()=>withPage(code,async page=>{
  await page.evaluate(()=>{
    const b=document.createElement('button');b.id='file';b.textContent='File'
    b.onclick=()=>app.openMenu(b,[['New','Save',()=>app.log.push('new')],null,['Delete','',()=>app.log.push('delete'),'D','danger']],app.icon)
    document.body.append(b)
  })
  await page.locator('#file').click()
  assert.equal(await page.getByRole('menuitem').count(),2)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>!app.menuOpen())
  assert.deepEqual(await log(page),['delete'])
  await page.locator('#file').click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!app.menuOpen()&&document.activeElement.id==='file')
}))

test('an agent finds every control by name and can change it',{skip},()=>withPage(code,async page=>{
  const result=await page.evaluate(async()=>{
    const labels=app.agent.snapshot().filter(e=>!e.offPage&&!['more','closed'].includes(e.component)).map(e=>e.label)
    const act=await app.agent.act({steps:[{ref:'Fabric',action:'setValue',args:['Silk']}]})
    return {labels,ok:act.ok,error:act.error?.message,value:document.querySelector('select[aria-label=Fabric]').value}
  })
  assert.ok(result.labels.every(Boolean),JSON.stringify(result.labels))
  for(const name of ['Fabric','Grouped','Tools'])assert.ok(result.labels.includes(name),name+' in '+JSON.stringify(result.labels))
  assert.equal(result.ok,true,result.error)
  assert.equal(result.value,'silk')
  assert.deepEqual(await log(page),['silk'])
}))
