// DOM regression check without private character assets.
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'

const server=await createServer({
  configFile:false,
  esbuild:{jsx:'automatic'},
  resolve:{alias:{'@/editor':resolve('src/app/nixie/vfx-editor/editor'),'@/lib':resolve('src/app/nixie/vfx-editor/lib')}},
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','lucide-react','clsx','tailwind-merge','three','lucide','fflate']},
  server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[{name:'panel-fixture',enforce:'pre',resolveId(id){if(id==='virtual:dynamic-version')return '\0qa:dynamic-version'},load(id){
    if(id==='\0qa:dynamic-version')return 'export default "qa"'
    // Only the private character-data modules are stubbed. Local asset
    // storage, HDR decoding, embedded defaults and UI remain real.
    if(id.endsWith('/src/epic/tables.js'))return 'export default {}'
    if(id.endsWith('/src/posing/solver-data.js'))return 'export const drivers=[],twists={},count=0,rows=[],columns=[],basis=[],packed=null,predictor=null'
  },configureServer(server){
    server.middlewares.use('/__panel_test',(_req,res)=>{
      res.setHeader('content-type','text/html')
      res.end('<!doctype html><html><body><main></main></body></html>')
    })
  }}]
})
let browser
try{
  await server.listen()
  browser=await chromium.launch({
    ...(process.env.HUMANOIT_BROWSER_PATH?{executablePath:process.env.HUMANOIT_BROWSER_PATH}:{channel:'chrome'}),
    args:['--no-sandbox','--disable-dev-shm-usage']
  })
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error('PAGE',e))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__panel_test')
  // Use the real busy styles in the lightweight panel fixture.
  const editorCss=await readFile(resolve('src/app/editor.css'),'utf8')
  await page.addStyleTag({content:editorCss.split('\n').filter(line=>line.includes('.busy')||
    line.startsWith('[hidden],')||line.startsWith('@keyframes delay')||line.startsWith('@keyframes rotate')||
    ['.param{','.param-head{','.param-tools{','.readout{','.fill{','.stack{'].some(prefix=>line.startsWith(prefix))).join('\n')+'\n:root{--paper:#332f2b}'})
  await page.evaluate(async()=>{
    const {scenePanel}=await import('/src/app/scene-panel.js')
    const T=await import('three')
    const photo=new T.DataTexture(new Float32Array(64*32*4).fill(1),64,32,T.RGBAFormat,T.FloatType)
    const {checkedBackground}=await import('/src/studio/background-settings.js')
    const {rememberBackground,importBackground}=await import('/src/app/background-library.js')
    const {qualitySet}=await import('/src/studio/quality.js')
    const asset={id:'1'.repeat(64),name:'Fixture.exr',format:'exr',size:16,width:8192,height:4096}
    await rememberBackground(asset)
    const other={...asset,id:'2'.repeat(64),name:'Other.exr'}
    await rememberBackground(other)
    const bytes=new Uint8Array([...new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n'),...Array.from({length:8},()=>[128,64,32,129]).flat()])
    const hdr=await importBackground(new File([bytes],'Portable.hdr'),16384)
    const updates=[],lighting=[],observations=[],warm=new Set(),widths=new Map([[asset.id,asset.width],[other.id,other.width],[hdr.id,hdr.width]])
    let cacheBytes=12*1024**2,clearCalls=0,showSources=false,sourceRenders=0,probeState='ready'
    const probeListeners=new Set(),cacheListeners=new Set(),cacheState={generating:false,clearing:false,cached:2}
    const layout=document.querySelector('main'),panelHost=document.createElement('div'),busy=document.createElement('div')
    busy.className='busy';busy.hidden=true;layout.replaceChildren(panelHost,busy)
    const reflectionKey=(id,res)=>id+':'+Math.min(widths.get(id)??res,res)
    const ctx={
      loading:false,dom:{root:layout,busy},
      tab:'Style',sub:'Scene',open:new Map(),pickerCleanups:[],
      s:{look:{light:'softbox',keyPower:73,point1Power:2,quality:{...qualitySet(),studio:true},
        sceneBackground:checkedBackground({id:asset.id,mode:'panorama',projection:'grounded',lighting:false},asset)},
        attachments:{sceneBackground:asset},camera:{}},
      stage:{camera:{aspect:1},setOptics(){},render(){sourceRenders++},model:{},update(model,look){updates.push(structuredClone(look))},background:{
        panoramaTexture(){return photo},
        get showLightSources(){return showSources},
        setShowLightSources(value){showSources=value},
        watchShadowStatus(fn){probeListeners.add(fn);fn(probeState);return ()=>probeListeners.delete(fn)},
        watchLightSources(fn){fn([{direction:[1,0,0],weight:.25,spread:.1}]);return ()=>{}},
        async prepare(asset){widths.set(asset.id,asset.width)},
        async reflectionCacheUsage(){return {bytes:cacheBytes,limit:512*1024**2,count:cacheState.cached}},
        watchReflectionCache(fn){cacheListeners.add(fn);fn(cacheState);return ()=>cacheListeners.delete(fn)},
        async clearReflections(){clearCalls++;cacheBytes=0;cacheState.cached=0;for(const fn of cacheListeners)fn(cacheState)},
        aliasCalibratedScene(id,asset){widths.set(asset.id,asset.width);for(const key of [...warm])if(key.startsWith(id+':'))warm.add(asset.id+key.slice(id.length))}
      }},
      body:{},view:{stop(){}},motion:{active:false},updateView(){},
      async task(_title,fn){return await fn()},notify(){},watch(fn){fn()},edit(fn,phase,options){
        if(this.loading)throw Error('The indicator must release the loading guard before commit.')
        fn(this.s)
        const bg=this.s.look.sceneBackground
        if(bg?.lighting){
          const res=this.s.look.environmentResolution??1024,key=reflectionKey(bg.id,res)
          observations.push({width:Math.min(widths.get(bg.id)??res,res),cold:!warm.has(key),message:busy.hidden?null:busy.textContent,
            opacity:getComputedStyle(busy).opacity,animation:getComputedStyle(busy).animationName,inert:layout.inert})
          warm.add(key)
        }
        if(options?.panel)mount()
      },error(e){throw e}
    }
    function mount(){
      for(const cleanup of ctx.pickerCleanups.splice(0))cleanup()
      panelHost.replaceChildren(scenePanel(ctx))
    }
    window.fixture={ctx,mount,updates,hdr,lighting,observations,get clearCalls(){return clearCalls},get sourceRenders(){return sourceRenders},setProbeState(value){probeState=value;for(const fn of probeListeners)fn(value)},cacheListeners,cacheState}
    mount()
  })
  assert.equal(await page.evaluate(()=>JSON.parse(humanoitSceneTiming.report()).actions.length),0)
  await page.evaluate(()=>humanoitSceneTiming.enable())
  const mode=page.getByRole('group',{name:'Scene lighting'})
  const quality=page.getByLabel('Rendering quality')
  const rig=mode.getByRole('button',{name:'Light rig'})
  const backgrounds=mode.getByRole('button',{name:'Background'})
  assert.equal(await rig.getAttribute('aria-pressed'),'true')
  assert.equal(await quality.inputValue(),'studio')
  assert.equal(await page.evaluate(()=>!!(document.querySelector('.quality-panel').compareDocumentPosition(document.querySelector('.scene-mode-bar'))&Node.DOCUMENT_POSITION_FOLLOWING)),true)
  const cards=page.locator('.mood-grid .mood')
  assert.deepEqual(await cards.allTextContents(),['Nocturne','Daylight','Sienna','Carbon','Softbox'])
  assert.equal(await cards.filter({hasText:'Softbox'}).getAttribute('aria-pressed'),'true')
  assert.deepEqual(await page.locator('details .section-title').allTextContents(),['Close-up lighting','Nail reflections','Point light 1','Point light 2'])
  assert.equal(await page.getByLabel('Key light value').inputValue(),'73')
  assert.equal(await page.locator('.scene-background-panel').count(),0)
  await backgrounds.click()
  await page.waitForFunction(()=>window.fixture.ctx.s.look.light==='none'&&!window.fixture.ctx.dom.root.inert)
  assert.equal(await backgrounds.getAttribute('aria-pressed'),'true')
  assert.equal(await cards.count(),0)
  assert.deepEqual(await page.evaluate(()=>{const l=window.fixture.ctx.s.look;return [l.light,l.sceneRigPreset,l.sceneBackground.lighting,l.keyPower,l.point1Power]}),['none','softbox',true,73,2])
  const root=page.locator('.scene-background-panel')
  const child=root.locator(':scope > details')
  assert.deepEqual(await child.locator(':scope > summary .section-title').allTextContents(),['Lighting','Camera','Character'])
  assert.equal(await root.getByLabel('Panorama projection').inputValue(),'grounded')
  assert.deepEqual(await root.getByLabel('Panorama projection').locator('option').allTextContents(),['Infinite skybox','Dome','Room'])
  assert.equal(await root.getByLabel('Panorama projection').isVisible(),true)
  assert.deepEqual(await root.locator(':scope > .pad .param-label').allTextContents(),['Photo capture height','Dome radius','Background rotation','Pitch adjustment','Roll adjustment'])
  const labels=async i=>child.nth(i).locator('.param-label').allTextContents()
  assert.deepEqual(await labels(0),['Background brightness','Environment light','Contact shadow','Cast shadow intensity','Cast shadow softness'])
  assert.deepEqual(await labels(1),['Field of view'])
  assert.deepEqual(await labels(2),['Placement X','Placement Y','Placement Z (Ground level)'])
  await child.nth(0).locator(':scope > summary').click()
  await page.waitForFunction(()=>window.fixture.ctx.open.get('Style.Scene.scene-background-controls.Lighting')===true)
  const clearCache=child.nth(0).getByRole('button',{name:'Clear reflection cache'})
  const usage=child.nth(0).locator('.reflection-cache-usage')
  await page.waitForFunction(()=>document.querySelector('.reflection-cache-usage')?.textContent==='12 / 512 MiB')
  assert.equal(await clearCache.isVisible(),true)
  await page.evaluate(()=>{const f=window.fixture;f.cacheState.generating=true;for(const fn of f.cacheListeners)fn(f.cacheState)})
  assert.equal(await clearCache.isDisabled(),true)
  await page.evaluate(()=>{const f=window.fixture;f.cacheState.generating=false;for(const fn of f.cacheListeners)fn(f.cacheState)})
  await clearCache.click()
  await page.waitForFunction(()=>document.querySelector('.reflection-cache-usage')?.textContent==='0 / 512 MiB')
  assert.equal(await usage.textContent(),'0 / 512 MiB')
  assert.equal(await page.evaluate(()=>window.fixture.clearCalls),1)
  assert.equal(await page.evaluate(()=>window.fixture.cacheListeners.size),1)
  const lighting=child.nth(0).getByLabel('Lighting resolution')
  assert.deepEqual(await lighting.locator('option').allTextContents(),['1K','2K','4K','8K'])
  assert.equal(await lighting.inputValue(),'1024')
  const cast=child.nth(0).getByLabel('HDRI cast shadows')
  assert.equal(await cast.inputValue(),'medium')
  await cast.selectOption('high')
  await page.waitForFunction(()=>window.fixture.ctx.s.look.sceneBackground.hdriShadowQuality==='high')
  const shadowResolution=child.nth(0).getByLabel('Shadow resolution')
  assert.equal(await shadowResolution.inputValue(),'1024')
  assert.equal(await cast.evaluate(el=>el.closest('.line').nextElementSibling?.querySelector('select')?.getAttribute('aria-label')),'Shadow resolution')
  assert.deepEqual(await shadowResolution.locator('option').allTextContents(),['256 × 256','512 × 512','1024 × 1024','2048 × 2048'])
  await shadowResolution.selectOption('2048')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.hdriShadowResolution),2048)
  assert.equal(await cast.inputValue(),'high')
  await cast.selectOption('low')
  assert.equal(await shadowResolution.inputValue(),'2048')
  await cast.selectOption('high')
  const sourceToggle=child.nth(0).getByLabel('Show light sources')
  assert.equal(await sourceToggle.isChecked(),false)
  await sourceToggle.check()
  assert.equal(await page.evaluate(()=>window.fixture.ctx.stage.background.showLightSources),true)
  assert.equal(await page.evaluate(()=>window.fixture.sourceRenders),1)
  assert.equal(await child.nth(0).getByText('1 directional source · 25% of ground light.',{exact:false}).count(),0)
  assert.equal(await child.nth(0).getByText('HDRI light probe ready.',{exact:true}).count(),0)
  await page.evaluate(()=>window.fixture.setProbeState('pending'))
  assert.equal(await child.nth(0).getByText('Analyzing HDRI light sources…',{exact:true}).isVisible(),true)
  await page.evaluate(()=>window.fixture.setProbeState('failed'))
  assert.equal(await child.nth(0).getByText('Could not analyze HDRI lights.',{exact:false}).isVisible(),true)
  await page.evaluate(()=>window.fixture.setProbeState('ready'))
  assert.equal(await child.nth(0).getByText('Could not analyze HDRI lights.',{exact:false}).count(),0)
  await sourceToggle.uncheck()
  const castStrength=child.nth(0).getByLabel('Cast shadow intensity value')
  await castStrength.fill('80');await castStrength.press('Enter')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.hdriShadowStrength),80)
  assert.equal(await child.nth(0).getByLabel('Cast shadow softness value').inputValue(),'100')
  await cast.selectOption('off')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.hdriShadowQuality),'off')
  assert.equal(await shadowResolution.count(),0)
  await cast.selectOption('medium')
  assert.equal(await shadowResolution.inputValue(),'2048')
  await cast.selectOption('off')
  await lighting.selectOption('2048')
  await page.waitForFunction(()=>window.fixture.ctx.s.look.environmentResolution===2048)
  const first2K=await page.evaluate(()=>window.fixture.observations.at(-1))
  assert.equal(first2K.width,2048)
  assert.equal(first2K.cold,true)
  assert.equal(first2K.inert,false)
  assert.equal(first2K.message,null)
  await lighting.selectOption('1024')
  await page.waitForFunction(()=>window.fixture.ctx.s.look.environmentResolution===1024)
  assert.equal(await page.evaluate(()=>window.fixture.observations.at(-1).message),null)
  await lighting.selectOption('2048')
  await page.waitForFunction(()=>window.fixture.ctx.s.look.environmentResolution===2048)
  assert.equal(await page.evaluate(()=>window.fixture.observations.at(-1).message),null)
  await child.nth(0).getByText('Use environmental lighting',{exact:true}).click()
  assert.equal(await child.nth(0).evaluate(el=>el.open),true)
  assert.deepEqual(await labels(0),['Background brightness','Contact shadow'])
  await child.nth(1).locator(':scope > summary').click()
  const fov=child.nth(1).getByLabel('Field of view value')
  await fov.fill('75')
  await fov.press('Enter')
  assert.equal(await fov.inputValue(),'75.0')
  await child.nth(2).locator(':scope > summary').click()
  const ground=child.nth(2).getByLabel('Placement Z (Ground level) value')
  await ground.fill('0.15')
  await ground.press('Enter')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.groundOffsetMeters),.15)
  await rig.click()
  assert.equal(await cards.filter({hasText:'Softbox'}).getAttribute('aria-pressed'),'true')
  assert.equal(await page.getByLabel('Key light value').inputValue(),'73')
  assert.deepEqual(await page.evaluate(()=>{const l=window.fixture.ctx.s.look;return [l.light,l.sceneBackground.lighting,l.sceneBackground.groundOffsetMeters]}),['softbox',false,.15])
  await cards.filter({hasText:'Carbon'}).click()
  await backgrounds.click()
  await page.waitForFunction(()=>window.fixture.ctx.s.look.light==='none'&&!window.fixture.ctx.dom.root.inert)
  assert.equal(await page.evaluate(()=>window.fixture.observations.at(-1).message),null)
  assert.deepEqual(await page.evaluate(()=>{const l=window.fixture.ctx.s.look;return [l.light,l.sceneRigPreset,l.sceneBackground.lighting]}),['none','graphite',true])
  // Loading another panorama in Background mode also enables environment light.
  await root.getByLabel('Scene background').selectOption('2'.repeat(64))
  await page.waitForFunction(()=>window.fixture.ctx.s.look.sceneBackground.id==='2'.repeat(64))
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.lighting),true)
  const hdrId=await page.evaluate(()=>window.fixture.hdr.id)
  await root.getByLabel('Scene background').selectOption(hdrId)
  await page.waitForFunction(id=>window.fixture.ctx.s.look.sceneBackground.id===id,hdrId)
  // Room edit uses a local draft; Cancel cannot mutate the project. The
  // photo coordinates are derived from the actual registration helpers.
  await root.getByLabel('Panorama projection').selectOption('room')
  await page.waitForFunction(()=>window.fixture.ctx.s.look.sceneBackground.projection==='room')
  const editRoom=root.getByRole('button',{name:'Edit room perimeter'})
  // Match the numeric control column, directly after the projection row.
  assert.equal(await editRoom.evaluate(el=>!!el.closest('.param')?.previousElementSibling?.querySelector('[aria-label="Panorama projection"]')),true)
  const captureControl=root.getByLabel('Photo capture height',{exact:true}).locator('xpath=ancestor::div[contains(@class,"readout")]')
  const editBounds=await editRoom.boundingBox(),captureBounds=await captureControl.boundingBox()
  assert.ok(Math.abs(editBounds.x-captureBounds.x)<1)
  assert.ok(Math.abs(editBounds.width-captureBounds.width)<1)
  await editRoom.click()
  const roomDialog=page.getByRole('dialog',{name:'Edit room perimeter'})
  await roomDialog.getByLabel('Enable ceiling perimeter').check()
  await roomDialog.getByRole('button',{name:'Cancel',exact:true}).click()
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room.ceilingEnabled),false)
  await editRoom.click()
  const canvas=roomDialog.getByLabel('Panorama room perimeter editor')
  const uv=await page.evaluate(async()=>{
    const {roomPointPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    return roomPointPhoto([0,-3],-s.cameraHeightMeters,s)
  })
  const bounds=await canvas.boundingBox()
  await canvas.dblclick({position:{x:uv[0]*bounds.width,y:uv[1]*bounds.height}})
  await roomDialog.getByLabel('Enable ceiling perimeter').check()
  await roomDialog.getByLabel('Wall height (m)').fill('4')
  await roomDialog.getByLabel('Wall height (m)').press('Tab')
  assert.equal(await roomDialog.getByLabel('Edit perimeter').count(),0)
  // Insert an independent ceiling node, then delete only the floor node.
  // The opposite perimeter must not acquire or lose a handle.
  const at=async(point,key)=>page.evaluate(async({point,key})=>{
    const {roomPointPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    return roomPointPhoto(point,key==='floor'?-s.cameraHeightMeters:4-s.cameraHeightMeters,s)
  },{point,key})
  const clickContour=async(point,key)=>{
    const uv=await at(point,key),box=await canvas.boundingBox()
    await canvas.dblclick({position:{x:uv[0]*box.width,y:uv[1]*box.height}})
  }
  await clickContour([3,0],'ceiling')
  await clickContour([0,-3],'floor')
  // Drag each of the paired corners independently, without a selector.
  const dragContour=async(from,to,key)=>{
    await canvas.scrollIntoViewIfNeeded()
    const a=await at(from,key),b=await at(to,key),box=await canvas.boundingBox()
    await page.mouse.move(box.x+a[0]*box.width,box.y+a[1]*box.height)
    await page.mouse.down()
    await page.mouse.move(box.x+b[0]*box.width,box.y+b[1]*box.height,{steps:5})
    await page.mouse.up()
  }
  await dragContour([3,3],[3.5,3],'ceiling')
  await dragContour([3,3],[3,3.5],'floor')
  await roomDialog.getByRole('button',{name:'Apply',exact:true}).click()
  let editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  assert.equal(editedRoom.floor.length,4);assert.equal(editedRoom.ceiling.length,5)
  assert.equal(editedRoom.ceilingEnabled,true);assert.equal(editedRoom.ceilingHeightMeters,4)
  assert.ok(editedRoom.ceiling.some(([x,z])=>Math.hypot(x-3.5,z-3)<.15))
  assert.ok(editedRoom.floor.some(([x,z])=>Math.hypot(x-3,z-3.5)<.15))
  const rotationControl=root.getByLabel('Background rotation value',{exact:true})
  const heading=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.rotation)
  await rotationControl.fill(heading===90?'0':'90')
  await rotationControl.press('Enter')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.rotation),heading===90?0:90)
  assert.deepEqual(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room),editedRoom)
  assert.equal(editedRoom.rotationAnchor,heading)
  // Manual tilt runs through the same room recalibration as automatic tilt.
  const photoAnchors=()=>page.evaluate(async()=>{
    const {roomPointPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    return ['floor','ceiling'].flatMap(k=>s.room[k].map(p=>roomPointPhoto(p,k==='floor'?-s.cameraHeightMeters:s.room.ceilingHeightMeters-s.cameraHeightMeters,s)))
  })
  const anchors=await photoAnchors()
  const pitchControl=root.getByLabel('Pitch adjustment value',{exact:true})
  const rollControl=root.getByLabel('Roll adjustment value',{exact:true})
  const tilt=await page.evaluate(()=>({pitch:window.fixture.ctx.s.look.sceneBackground.pitch,roll:window.fixture.ctx.s.look.sceneBackground.roll}))
  await pitchControl.fill(String(tilt.pitch+3));await pitchControl.press('Enter')
  await rollControl.fill(String(tilt.roll-3));await rollControl.press('Enter')
  const movedAnchors=await photoAnchors()
  anchors.forEach((p,i)=>assert.ok(Math.hypot(p[0]-movedAnchors[i][0],p[1]-movedAnchors[i][1])<1e-7))
  editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  // Invalid tilt is rejected atomically instead of detaching the corners.
  await pitchControl.fill('90');await pitchControl.press('Enter')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.pitch),tilt.pitch+3)
  assert.deepEqual(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room),editedRoom)
  // Restore the heading before testing the remaining save/reset behavior.
  await rotationControl.fill(String(heading));await rotationControl.press('Enter')
  // Select a wall face (not a floor/ceiling handle) and persist its lock.
  // Use the middle of the wall opposite the initial floor edge.
  const face=await page.evaluate(async()=>{
    const {roomPointPhoto,roomWallAtPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    const uv=roomPointPhoto([0,3],0,s)
    return {uv,index:roomWallAtPhoto(uv,s)}
  })
  assert.notEqual(face.index,null)
  const beforeLock=editedRoom
  const pickFace=async()=>{
    const box=await canvas.boundingBox()
    await canvas.click({position:{x:face.uv[0]*box.width,y:face.uv[1]*box.height}})
  }
  const vertical=roomDialog.getByLabel('Vertical wall',{exact:true})
  await editRoom.click()
  assert.equal(await vertical.isDisabled(),true)
  await pickFace()
  assert.equal(await vertical.isEnabled(),true)
  await vertical.check()
  await roomDialog.getByRole('button',{name:'Cancel',exact:true}).click()
  assert.deepEqual(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room),beforeLock)
  await editRoom.click()
  await pickFace()
  await vertical.check()
  await roomDialog.getByRole('button',{name:'Apply',exact:true}).click()
  editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  assert.deepEqual(editedRoom.floor,beforeLock.floor)
  assert.deepEqual(editedRoom.verticalWalls,editedRoom.floor.map((_,i)=>i===face.index))
  const lockedNode=await page.evaluate(async index=>{
    const {roomParams,roomCornerPlanes,constrainRoomPoint}=await import('/src/studio/room-geometry.js')
    const room=window.fixture.ctx.s.look.sceneBackground.room
    if(room.ceiling.some((p,i)=>Math.hypot(...p.map((v,j)=>v-constrainRoomPoint(p,roomCornerPlanes(room,i))[j]))>1e-6))
      throw Error('A ceiling point escaped its locked wall plane')
    const u=roomParams(room,'floor')[index]
    return roomParams(room,'ceiling').findIndex(v=>Math.abs(u-v)<1e-7)
  },face.index)
  assert.ok(lockedNode>=0)
  await editRoom.click()
  await pickFace()
  assert.equal(await vertical.isChecked(),true)
  await vertical.uncheck()
  await roomDialog.getByRole('button',{name:'Cancel',exact:true}).click()
  assert.deepEqual(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room),editedRoom)
  // Drag the locked ceiling vertically: update the shared height in the
  // live field and leave the floor and ceiling X/Z geometry untouched.
  const beforeHeight=editedRoom
  await editRoom.click()
  const heightField=roomDialog.getByLabel('Wall height (m)')
  const heightUV=async height=>page.evaluate(async({height,index})=>{
    const {roomPointPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    return roomPointPhoto(s.room.ceiling[index],height-s.cameraHeightMeters,s)
  },{height,index:lockedNode})
  const dragHeight=async(from,to)=>{
    await canvas.scrollIntoViewIfNeeded()
    const a=await heightUV(from),b=await heightUV(to),box=await canvas.boundingBox()
    await page.mouse.move(box.x+a[0]*box.width,box.y+a[1]*box.height)
    await page.keyboard.down('Shift')
    await page.mouse.down()
    await page.mouse.move(box.x+b[0]*box.width,box.y+b[1]*box.height,{steps:6})
    await page.mouse.up()
    await page.keyboard.up('Shift')
    assert.ok(Math.abs(Number(await heightField.inputValue())-to)<.08)
  }
  await dragHeight(beforeHeight.ceilingHeightMeters,3)
  // Numeric entry moves the handle, which can then be dragged again.
  await heightField.fill('3.4');await heightField.press('Tab')
  await dragHeight(3.4,3.2)
  await roomDialog.getByRole('button',{name:'Apply',exact:true}).click()
  editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  assert.ok(Math.abs(editedRoom.ceilingHeightMeters-3.2)<.08)
  assert.deepEqual(editedRoom.floor,beforeHeight.floor)
  assert.deepEqual(editedRoom.ceiling,beforeHeight.ceiling)
  assert.deepEqual(editedRoom.verticalWalls,beforeHeight.verticalWalls)
  // Nonflat mode selects a single upper vertex and permits its elevation
  // to change without altering the other heights or the wall footprint.
  const beforeSloped=editedRoom
  await editRoom.click()
  const flat=roomDialog.getByLabel('Flat ceiling',{exact:true})
  assert.equal(await flat.isChecked(),true)
  await flat.uncheck()
  const cornerHeight=roomDialog.getByLabel('Corner height (m)')
  assert.equal(await cornerHeight.isDisabled(),true)
  const a=await heightUV(beforeSloped.ceilingHeightMeters),b=await heightUV(2.8)
  await canvas.scrollIntoViewIfNeeded()
  const roofBox=await canvas.boundingBox()
  await page.mouse.move(roofBox.x+a[0]*roofBox.width,roofBox.y+a[1]*roofBox.height)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.mouse.move(roofBox.x+b[0]*roofBox.width,roofBox.y+b[1]*roofBox.height,{steps:6})
  await page.mouse.up()
  await page.keyboard.up('Shift')
  assert.ok(Math.abs(Number(await cornerHeight.inputValue())-2.8)<.08)
  await cornerHeight.fill('2.9');await cornerHeight.press('Tab')
  await roomDialog.getByRole('button',{name:'Apply',exact:true}).click()
  editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  assert.deepEqual(editedRoom.ceilingHeightsMeters,beforeSloped.ceiling.map((_,i)=>i===lockedNode?2.9:beforeSloped.ceilingHeightMeters))
  assert.deepEqual(editedRoom.floor,beforeSloped.floor)
  assert.deepEqual(editedRoom.ceiling,beforeSloped.ceiling)
  assert.deepEqual(editedRoom.verticalWalls,beforeSloped.verticalWalls)
  // A ridge is a forced diagonal between two real roof nodes.
  await editRoom.click()
  await roomDialog.getByRole('button',{name:'Roof ridge',exact:true}).click()
  const endpoints=await page.evaluate(async()=>{
    const {roomPointPhoto}=await import('/src/studio/room-photo.js')
    const s=window.fixture.ctx.s.look.sceneBackground
    return [0,3].map(i=>roomPointPhoto(s.room.ceiling[i],s.room.ceilingHeightsMeters[i]-s.cameraHeightMeters,s))
  })
  for(const [u,v] of endpoints){
    const box=await canvas.boundingBox()
    await canvas.click({position:{x:u*box.width,y:v*box.height}})
  }
  await roomDialog.getByRole('button',{name:'Apply',exact:true}).click()
  editedRoom=await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room)
  assert.deepEqual(editedRoom.ceilingRidges,[[0,3]])
  const reset=root.getByRole('button',{name:'Reset scene to defaults'})
  assert.equal(await reset.isDisabled(),true)
  const save=root.getByRole('button',{name:'Save to Scene Library'})
  await save.click()
  const modal=page.getByRole('dialog',{name:'Save to Scene Library'})
  await modal.getByLabel('Scene name').fill('Laboratory photo')
  const downloaded=page.waitForEvent('download')
  await modal.getByRole('button',{name:'Save',exact:true}).click()
  assert.equal((await downloaded).suggestedFilename(),'Laboratory photo.hdr')
  await page.waitForFunction(id=>window.fixture.ctx.s.look.sceneBackground.id!==id,hdrId)
  await reset.waitFor()
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Reset scene to defaults'&&!b.disabled))
  assert.equal(await root.getByLabel('Lighting resolution').inputValue(),'2048')
  assert.deepEqual(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.room),editedRoom)
  const brightness=child.nth(0).getByLabel('Background brightness value')
  await brightness.fill('60');await brightness.press('Enter')
  assert.equal(await page.evaluate(()=>window.fixture.ctx.s.look.sceneBackground.brightness),60)
  await reset.click()
  await page.waitForFunction(()=>window.fixture.ctx.s.look.sceneBackground.brightness===100)
  await root.getByLabel('Scene background').selectOption('preset')
  await page.waitForFunction(()=>!window.fixture.ctx.s.look.sceneBackground)
  assert.match(await root.textContent(),/Photos and solid colors keep your studio lights/)
  assert.deepEqual(await child.locator(':scope > summary .section-title').allTextContents(),['Lighting','Camera','Character'])
  await rig.click()
  assert.equal(await cards.filter({hasText:'Carbon'}).getAttribute('aria-pressed'),'true')
  await page.waitForFunction(()=>JSON.parse(humanoitSceneTiming.report()).actions.some(a=>a.action==='Reset/apply scene defaults'))
  const timings=await page.evaluate(()=>JSON.parse(humanoitSceneTiming.report()))
  const actions=timings.actions
  for(const label of ['Switch lighting mode','Select/edit background','Change lighting resolution','Toggle environmental lighting','Reset/apply scene defaults'])
    assert.ok(actions.some(a=>a.action===label&&a.status==='ok'),label)
  assert.ok(actions.some(a=>a.phases.some(p=>p.label==='Editor commit')))
  assert.ok(actions.some(a=>a.phases.some(p=>p.label==='Prepare scene textures')))
  assert.ok(actions.some(a=>Number.isFinite(a.nextAnimationFrameDelayMs)))
  assert.ok(actions.every(a=>a.totalMs>=0&&a.status==='ok'))
  assert.ok(!actions.some(a=>a.phases.some(p=>p.label==='Paint reflection status')))
  const result=await page.evaluate(()=>({observations:window.fixture.observations,hidden:window.fixture.ctx.dom.busy.hidden,
    inert:window.fixture.ctx.dom.root.inert,loading:window.fixture.ctx.loading}))
  assert.ok(result.observations.some(o=>o.cold))
  assert.ok(result.observations.every(o=>!o.inert&&o.message===null))
  assert.equal(result.hidden,true);assert.equal(result.inert,false);assert.equal(result.loading,false)
  console.log('PASS: clear reflection cache control, live usage, pending lockout and listener cleanup.')
  console.log('PASS: cold and warm scene changes commit without acquiring the editor-wide busy lock.')
  await page.evaluate(()=>humanoitSceneTiming.disable())
  console.log('PASS: opt-in browser timing, scene action breakdown, editor commit, cache preparation, next-frame signal and JSON export.')
  console.log('PASS: quality order, native scene selector, five presets and original sections, automatic lighting, preserved values, direct background controls, collapsibles, FOV, placement, lighting resolution, named portable HDR save and reset.')
}finally{await browser?.close();await server.close()}
