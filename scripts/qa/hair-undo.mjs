// Undo and redo in Hair Studio must keep the open page and brush.
// Run against the local editor in a fresh Chrome profile.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
page.setDefaultTimeout(45000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const url=new URL(process.env.HUMANOIT_URL||'http://127.0.0.1:5848/editor.html')
url.searchParams.set('qa','1')
url.searchParams.set('tab','Hair')
const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true'&&!window.humanoit.loading,null,{timeout:180000})
const button=async name=>{await page.getByRole('button',{name,exact:true}).click();await ready()}
const length=()=>page.evaluate(()=>humanoit.s.look.groom.length)
const place=()=>page.evaluate(()=>({
  editing:[...document.querySelectorAll('.groom-studio button')].some(b=>b.textContent==='Back to library'),
  brush:document.querySelector('[aria-label="Hair brush"] [aria-pressed="true"]')?.textContent
}))
try{
  await page.goto(url.href)
  await ready()
  await button('Apply cut')
  await button('Edit hairstyle')
  await button('Comb')
  const before=await place(),start=await length()
  assert.deepEqual(before,{editing:true,brush:'Comb'})
  await page.evaluate(()=>humanoit.edit(s=>{s.look.groom.length+=10},'commit'))
  await page.keyboard.press('Control+z')
  await ready()
  assert.equal(await length(),start)
  assert.deepEqual(await place(),before,'undo closed the hair editor')
  await page.keyboard.press('Control+Shift+z')
  await ready()
  assert.equal(await length(),start+10)
  assert.deepEqual(await place(),before,'redo closed the hair editor')
  // Cutting works on the strands, so they must stay on screen with the brush.
  await button('Cut')
  await page.keyboard.press('Control+z')
  await ready()
  assert.equal((await place()).brush,'Cut')
  assert.equal(await page.evaluate(()=>humanoit.stage.figure.studio.mode),'Strands')
  assert.deepEqual(errors,[])
  console.log('Hair Studio keeps its page and brush through undo and redo.')
}finally{await browser.close()}
