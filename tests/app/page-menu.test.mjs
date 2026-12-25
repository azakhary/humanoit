import test from 'node:test'
import assert from 'node:assert/strict'
import {binary,withPage} from '../browser.mjs'

const skip=!binary&&'No Chrome or Chromium found. Set HUMANOIT_BROWSER.'
const code=`
  import './src/app/nixie/widgets.css'
  import './src/app/editor.css'
  import './src/app/controls/theme.css'
  import {installPageMenu,setPageChoices} from './src/app/controls/page-menu.ts'
  import {contextMenu} from './src/app/controls/menu.ts'
  import {keyHint,localTip} from './src/app/controls/kbd.ts'
  import {pageChoices} from './src/app/context-menus.ts'
  import {attr,button,div,h,section,tool} from './src/app/ui.ts'
  export {localTip}
  export const log=[],hint=text=>{const el=keyHint(text);document.body.append(el);return el}
  const act=name=>()=>log.push(name)
  installPageMenu()
  const ctx={tab:'Body',sub:'Params',open:new Map(),undo:[1],redo:[],watch(){},travel:step=>log.push('travel '+step),
    preferences:act('settings'),help:act('help'),files:{save:act('save')},
    fileChoices:()=>[['New project','FilePlus2',act('new')]]}
  export const folds=[section(ctx,'Height',div('')),section(ctx,'Weight',div(''),true)]
  const row=attr(div('param',tool('RotateCcw','Reset height',act('reset'),'reset-value')),{'data-test':'row'})
  const fields=div('fields',row,...folds)
  const editor=div('tool-panel',button('Reset Body',act('reset tab'),'RotateCcw','link reset-tab'),fields)
  const gallery=h('aside','gallery',div('sidebar-toggle'),editor)
  ctx.dom={gallery}
  const own=div('own','Own menu')
  contextMenu(own,'Own',()=>[['Only this','Check',act('own')]])
  const input=Object.assign(h('input','name'),{value:'Mara Lind'})
  const secret=Object.assign(h('input','secret'),{type:'password',value:'hidden'})
  const dialog=h('dialog','',tool('X','Close settings',act('close')),h('p','','Dialog text'))
  document.body.classList.add('pg-editor-shell')
  document.body.append(div('topbar','Bar'),gallery,own,h('label','','Name',input),h('label','','Key',secret),
    attr(h('a','link','NixieFX'),{href:'https://example.com/'}),dialog)
  export const show=()=>dialog.showModal()
  setPageChoices(pageChoices(ctx,act('hide')),message=>log.push(message))
`
const items=page=>page.getByRole('menuitem').evaluateAll(all=>all.map(el=>el.label+(el.disabled?' (off)':'')))
const shown=page=>page.getByRole('menu').first().waitFor()
const right=async (page,target,options)=>{
  await page.locator(target).click({button:'right',...options})
  if(!options?.modifiers)await shown(page)
}
async function run(use){
  await withPage(code,async page=>{
    await page.emulateMedia({reducedMotion:'reduce'})
    await use(page,()=>page.evaluate(()=>app.log))
  })
}

test('every area without its own menu opens ours instead of the browser’s',{skip},()=>run(async(page,log)=>{
  await page.evaluate(()=>{
    window.native=0
    addEventListener('contextmenu',event=>{if(!event.defaultPrevented)native++})
  })
  await right(page,'[data-test=row]',{position:{x:3,y:3}})
  assert.equal(await page.getByRole('menu',{name:'Page'}).count(),1)
  assert.deepEqual(await items(page),['Reset height','Reset Body','Undo','Redo (off)',
    'Hide tool panel','Collapse sidebar','Save project','Settings','Shortcuts and help'])
  await page.getByRole('menuitem',{name:'Reset height'}).click()
  await page.getByRole('menu').waitFor({state:'hidden'})
  await right(page,'.topbar')
  assert.deepEqual(await items(page),['New project'])
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({state:'hidden'})
  await right(page,'.own')
  await page.getByRole('menuitem',{name:'Only this'}).click()
  await page.getByRole('menu').waitFor({state:'hidden'})
  await right(page,'summary:has-text("Height")')
  await page.getByRole('menuitem',{name:'Expand all sections'}).click()
  assert.deepEqual(await page.evaluate(()=>app.folds.map(fold=>fold.open)),[true,true])
  assert.deepEqual(await log(),['reset','own'])
  assert.equal(await page.evaluate(()=>native),0)
}))

test('Shift and a right click still reach the browser menu',{skip},()=>run(async page=>{
  await right(page,'.topbar',{modifiers:['Shift']})
  await page.waitForTimeout(100)
  assert.equal(await page.getByRole('menu').count(),0)
}))

test('text fields offer editing actions and a password is never copied',{skip},()=>run(async page=>{
  await page.context().grantPermissions(['clipboard-read','clipboard-write']).catch(()=>{})
  const field=page.locator('.name')
  await field.evaluate(el=>{el.focus();el.setSelectionRange(0,5)})
  await field.dispatchEvent('contextmenu',{bubbles:true,cancelable:true,clientX:40,clientY:40})
  await shown(page)
  assert.deepEqual(await items(page),['Cut','Copy','Paste','Select all'])
  await page.getByRole('menuitem',{name:'Select all'}).click()
  await page.getByRole('menu').waitFor({state:'hidden'})
  assert.deepEqual(await field.evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,9])
  await right(page,'.secret')
  assert.deepEqual(await items(page),['Cut (off)','Copy (off)','Paste','Select all'])
}))

test('links and dialogs offer their own actions above an open dialog',{skip},()=>run(async(page,log)=>{
  await right(page,'a.link')
  assert.deepEqual((await items(page)).slice(0,2),['Open in new tab','Copy link'])
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({state:'hidden'})
  await page.evaluate(()=>app.show())
  await right(page,'dialog p')
  await page.getByRole('menuitem',{name:'Close settings'}).click()
  assert.deepEqual(await log(),['close'])
}))

test('shortcuts are separate key caps, not run together',{skip},()=>run(async page=>{
  await right(page,'[data-test=row]',{position:{x:3,y:3}})
  const caps=page.getByRole('menuitem',{name:'Redo'}).locator('[data-slot=kbd]')
  const text=await caps.allTextContents()
  assert.ok([['Ctrl','Shift','Z'],['⇧','⌘','Z']].some(keys=>keys.join()===text.join()),text.join())
  const boxes=await caps.evaluateAll(all=>all.map(el=>el.getBoundingClientRect().toJSON()))
  for(let i=1;i<boxes.length;i++)assert.ok(boxes[i].left-boxes[i-1].right>=3)
  const hint=await page.evaluate(()=>{
    const el=app.hint('Shift + 1 / 3')
    return [el.textContent,[...el.querySelectorAll('[data-slot=kbd]')].map(cap=>cap.textContent)]
  })
  assert.deepEqual(hint,['Shift + 1 / 3',['Shift','1','3']])
  assert.match(await page.evaluate(()=>app.localTip('Undo (⌘Z)')),/^Undo \((Ctrl\+Z|⌘Z)\)$/)
}))
