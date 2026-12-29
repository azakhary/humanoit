import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {frameGate,syntheticPixels} from '../../src/studio/synthetic-comparison.js'

test('synthetic treatment is deterministic and does not mutate original RGBA pixels',()=>{
  const input=new Uint8ClampedArray([10,20,30,255,240,10,80,0])
  assert.deepEqual(syntheticPixels(input,0),input)
  const expected=new Uint8ClampedArray([22,25,30,255,234,16,80,0])
  assert.deepEqual(syntheticPixels(input),expected)
  assert.deepEqual(input,new Uint8ClampedArray([10,20,30,255,240,10,80,0]))
})

test('a viewport revision or close rejects pending results without invalidating a later pass',async()=>{
  const gate=frameGate(),first=gate.begin()
  let complete
  const pending=new Promise(resolve=>complete=resolve).then(()=>gate.current(first))
  gate.invalidate();complete()
  assert.equal(await pending,false)
  const second=gate.begin()
  assert.equal(gate.current(second),true)
  gate.close()
  assert.equal(gate.current(second),false)
  const latest=gate.begin()
  assert.equal(gate.current(second),false)
  assert.equal(gate.current(latest),true)
})

test('editor opts into the comparison and stage owns its lifecycle',async()=>{
  const editor=await readFile(new URL('../../src/app/editor.js',import.meta.url),'utf8')
  const stage=await readFile(new URL('../../src/studio/stage.js',import.meta.url),'utf8')
  const quality=await readFile(new URL('../../src/studio/quality-pipeline.js',import.meta.url),'utf8')
  assert.match(editor,/syntheticComparison:new URL\(location.href\).searchParams.get\('syntheticComparison'\)==='1'/)
  assert.match(stage,/syntheticComparison=false/)
  assert.match(stage,/if\(syntheticComparison\)\{\s*const \{mountSyntheticComparison\}=await import\('\.\/synthetic-comparison\.js'\)/)
  assert.match(stage,/if\(!studioOnly\)comparison\?\.invalidate\(\)/)
  assert.match(stage,/dispose\(\)\{\s*comparison\?\.dispose\(\)/)
  assert.match(quality,/paint\(0\);if\(adaptive\)onPreviewRefresh\?\.\(\)/)
  assert.match(quality,/sample\(\)\s*if\(!still&&!output\)onPreviewRefresh\?\.\(\)/)
})

// Real isolated browser using only a synthetic colored canvas. The feature has
// no network, model, paid provider, character pack or GPU runtime dependency.
if(process.env.SYNTHETIC_COMPARISON_BROWSER==='1')test('browser comparison follows, splits, cancels and releases the exact viewport',async t=>{
  const module=await readFile(new URL('../../src/studio/synthetic-comparison.js',import.meta.url),'utf8')
  const browser=await chromium.launch({...(process.env.SYNTHETIC_COMPARISON_BROWSER_EXECUTABLE?{executablePath:process.env.SYNTHETIC_COMPARISON_BROWSER_EXECUTABLE}:{channel:'chrome'}),headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage(),errors=[],requests=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>requests.push(new URL(request.url()).pathname))
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({body:'<title>Synthetic viewport</title><div id="host" style="position:relative;width:640px;height:400px"><canvas id="source" width="64" height="40" style="width:640px;height:400px"></canvas></div>',contentType:'text/html'})
    if(path==='/comparison.js')return route.fulfill({body:module,contentType:'text/javascript'})
    return route.abort()
  })
  await page.goto('https://comparison.test/')
  await page.evaluate(async()=>{
    const {mountSyntheticComparison}=await import('/comparison.js')
    window.source=document.getElementById('source')
    window.paint=color=>{const c=source.getContext('2d');c.fillStyle=color;c.fillRect(0,0,source.width,source.height)}
    window.mount=()=>window.comparison=mountSyntheticComparison(document.getElementById('host'),source)
    window.control=id=>document.querySelector('[data-synthetic-comparison]').shadowRoot.getElementById(id)
    window.frame=()=>document.querySelector('[data-synthetic-frame]')
    window.pixel=canvas=>[...canvas.getContext('2d').getImageData(0,0,1,1).data]
    paint('rgb(10,20,30)');mount()
  })
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)
  await page.evaluate(()=>{control('open').click();control('run').click()})
  await page.locator('[data-synthetic-frame]').waitFor()
  assert.deepEqual(await page.evaluate(()=>pixel(source)),[10,20,30,255])
  assert.deepEqual(await page.evaluate(()=>pixel(frame())),[22,25,30,255])
  await page.evaluate(()=>{control('split').value='75';control('split').dispatchEvent(new Event('input'))})
  assert.equal(await page.locator('[data-synthetic-frame]').evaluate(canvas=>canvas.style.clipPath),'inset(0px 0px 0px 75%)')
  await page.evaluate(()=>{window.previous=frame();paint('rgb(30,40,50)');comparison.invalidate()})
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)
  assert.deepEqual(await page.evaluate(()=>[previous.width,previous.height]),[0,0])
  await page.locator('[data-synthetic-frame]').waitFor()
  assert.deepEqual(await page.evaluate(()=>pixel(frame())),[41,44,50,255])

  // Manual pass invalidated before its animation-frame callback cannot publish.
  await page.evaluate(()=>{
    control('follow').checked=false;control('follow').dispatchEvent(new Event('change'))
    control('run').click();comparison.invalidate()
  })
  await page.waitForTimeout(220)
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)
  await page.evaluate(()=>{control('run').click();control('reset').click()})
  await page.waitForTimeout(50)
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)
  assert.equal(await page.evaluate(()=>control('report').textContent),'Original viewport')

  await page.evaluate(()=>control('run').click())
  await page.locator('[data-synthetic-frame]').waitFor()
  await page.evaluate(()=>{control('hide').click();dispatchEvent(new Event('pagehide'))})
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)

  await page.evaluate(()=>{
    control('open').click();control('run').click()
    comparison.dispose();comparison.dispose()
    dispatchEvent(new Event('resize'))
  })
  await page.waitForTimeout(220)
  assert.equal(await page.locator('[data-synthetic-frame]').count(),0)
  assert.equal(await page.locator('[data-synthetic-comparison]').count(),0)
  assert.equal(await page.locator('#source').count(),1)
  assert.deepEqual(await page.evaluate(()=>pixel(source)),[30,40,50,255])
  assert.deepEqual(errors,[])
  assert.deepEqual(requests,['/','/comparison.js'])
})
