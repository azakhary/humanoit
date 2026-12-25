import test from 'node:test'
import assert from 'node:assert/strict'
import {binary,withPage} from '../browser.mjs'

const skip=!binary&&'No Chrome or Chromium found. Set HUMANOIT_BROWSER.'
const code=`
  import './src/app/nixie/widgets.css'
  import './src/app/editor.css'
  import './src/app/controls/theme.css'
  import {sections} from './src/app/frame.ts'
  import {contextMenu} from './src/app/controls/menu.ts'
  import {sectionMenu,viewportMenu} from './src/app/context-menus.ts'
  import {views} from './src/studio/view.js'
  import {button,buttonGroup,div,h} from './src/app/ui.ts'
  export const log=[]
  const nav=h('nav','library-rail mode-tabs'),gallery=h('aside','gallery',nav)
  document.body.classList.add('pg-editor-shell')
  document.body.append(gallery)
  export const build=engine=>sections(nav,engine,id=>log.push(id),()=>log.push('help'))
  build('epic')
  const box=div('box',h('input'))
  box.tabIndex=0
  box.style.cssText='width:200px;height:80px'
  document.body.append(box)
  contextMenu(box,'Row',()=>[['Open','FolderOpen',()=>log.push('open')],null,['Delete','Trash2',()=>log.push('delete'),'','danger']])
  const host=div('host')
  host.style.cssText='width:300px;height:200px'
  document.body.append(host)
  const check=name=>Object.assign(document.createElement('input'),{type:'checkbox',onchange(){log.push(name+' '+this.checked)}})
  const root=div(''),hair=check('hair'),cloth=check('cloth')
  root.append(hair,cloth)
  document.body.append(root)
  let view='Front'
  viewportMenu({focus:id=>log.push(id),view:{orient(id){view=views[id];log.push(id)},name:()=>view},dom:{root,finder:{}}},host,()=>({hair,cloth}))
  const nav2=div('sections')
  nav2.tabIndex=0
  nav2.textContent='Sections'
  document.body.append(nav2)
  const ctx={tab:'Body',sub:'Sculpt',switchTab:(tab,_,page)=>log.push(tab+' '+page)}
  contextMenu(nav2,'Editor sections',()=>sectionMenu(ctx,{tab:'Body',names:['Params','Sculpt'],gallery,hide(){}}))
  const row=buttonGroup('History',button('Undo',()=>log.push('undo')),button('Redo',()=>log.push('redo')))
  document.body.append(row)
`
const log=page=>page.evaluate(()=>app.log)

test('the sidebar groups every section and remembers when it is collapsed',{skip},()=>withPage(code,async page=>{
  await page.setViewportSize({width:1440,height:900})
  assert.deepEqual(await page.getByRole('group',{name:'Character'}).getByRole('button').allTextContents(),['Body','Face','Eyes','Hair','Hands','Feet'])
  await page.getByRole('button',{name:'Hair'}).click()
  await page.getByRole('button',{name:'Shortcuts and help'}).click()
  assert.deepEqual(await log(page),['Hair','help'])
  const width=()=>page.locator('.library-rail').evaluate(el=>el.offsetWidth)
  const full=await width()
  await page.getByRole('button',{name:'Collapse sidebar'}).click()
  assert.ok(await width()<60&&full>140)
  await page.evaluate(()=>app.build('momentum'))
  const toggle=page.getByRole('button',{name:'Expand sidebar'})
  assert.equal(await toggle.getAttribute('aria-expanded'),'false')
  assert.equal(await page.getByRole('button',{name:'Face',exact:true}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Pose',exact:true}).count(),1)
  await toggle.click()
  assert.equal(await width(),full)
}))

test('a right click opens a named menu and Escape returns focus',{skip},()=>withPage(code,async page=>{
  const box=page.locator('.box')
  await box.click({button:'right',position:{x:150,y:60}})
  await page.getByRole('menu',{name:'Row'}).waitFor()
  assert.deepEqual(await log(page),[],'opening must not choose an item')
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({state:'hidden'})
  assert.equal(await box.evaluate(el=>el===document.activeElement),true)
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem',{name:'Delete'}).click()
  assert.deepEqual(await log(page),['delete'])
}))

test('an area menu leaves text fields to the page menu',{skip},()=>withPage(code,async page=>{
  await page.locator('.box input').click({button:'right'})
  await page.waitForTimeout(100)
  assert.equal(await page.getByRole('menu').count(),0)
}))

test('a right drag pans and a still right click opens the viewport menu',{skip},()=>withPage(code,async page=>{
  const box=await page.locator('.host').boundingBox(),x=box.x+50,y=box.y+50
  await page.mouse.move(x,y)
  await page.mouse.down({button:'right'})
  await page.mouse.move(x+40,y,{steps:3})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(100)
  assert.equal(await page.getByRole('menu').count(),0)
  await page.mouse.click(x,y,{button:'right'})
  await page.getByRole('menuitem',{name:/Fit view/}).click()
  assert.deepEqual(await log(page),['full'])
}))

test('the viewport menu checks what is shown and picks an angle from a submenu',{skip},()=>withPage(code,async page=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  const open=()=>page.locator('.host').click({button:'right',position:{x:40,y:40}})
  const closed=()=>page.getByRole('menu').first().waitFor({state:'hidden'})
  await open()
  const hair=page.getByRole('menuitemcheckbox',{name:'Show hair'})
  assert.equal(await hair.getAttribute('aria-checked'),'false')
  await hair.click()
  await closed()
  await open()
  assert.equal(await hair.getAttribute('aria-checked'),'true')
  await page.keyboard.press('c')
  await page.keyboard.press('ArrowRight')
  const angles=page.getByRole('menu',{name:'Camera angle'})
  assert.equal(await angles.getByRole('menuitemradio',{name:'Front'}).getAttribute('aria-checked'),'true')
  await page.keyboard.press('ArrowLeft')
  await angles.waitFor({state:'hidden'})
  await page.keyboard.press('ArrowRight')
  await angles.getByRole('menuitemradio',{name:'Back'}).click()
  await closed()
  await open()
  await page.getByRole('menuitem',{name:'Camera angle'}).click()
  assert.equal(await angles.getByRole('menuitemradio',{name:'Back'}).getAttribute('aria-checked'),'true')
  assert.deepEqual(await log(page),['hair true','back'])
}))

test('the section menu marks the open page and shortcuts name this system’s keys',{skip},()=>withPage(code,async page=>{
  await page.locator('.sections').click({button:'right'})
  const pages=page.getByRole('group',{name:'Body'})
  await pages.waitFor()
  assert.deepEqual(await pages.getByRole('menuitemradio',{checked:true}).allInnerTexts(),['Sculpt'])
  const toggle=page.getByRole('menuitem',{name:'Collapse sidebar'})
  assert.match(await toggle.getAttribute('aria-keyshortcuts'),/^(Control|Meta)\+B$/)
  await pages.getByRole('menuitemradio',{name:'Params'}).click()
  assert.deepEqual(await log(page),['Body Params'])
}))

test('a button group is named, joined and runs each button',{skip},()=>withPage(code,async page=>{
  const group=page.getByRole('group',{name:'History'})
  await group.getByRole('button',{name:'Undo'}).click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  assert.deepEqual(await log(page),['undo','redo'])
  const [a,b]=await group.getByRole('button').evaluateAll(all=>all.map(el=>el.getBoundingClientRect().toJSON()))
  assert.equal(a.right,b.left)
  assert.equal(await group.getByRole('button',{name:'Redo'}).evaluate(el=>getComputedStyle(el).borderLeftWidth),'0px')
}))
