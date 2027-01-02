import {fabricPage} from './fabric-page.mjs'
// CLOTH_WEBGL=1 node --test tests/clothing/shader-webgl.test.mjs
// No app server, existing tabs or project state required.
import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

if(process.env.CLOTH_WEBGL==='1')test('WebGL2 dye on a color map with a tone',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage(),errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await fabricPage(page)
    const data=await page.evaluate(async()=>{
      const {T,createGarmentMaterial,updateGarmentMaterial,garmentUniforms}=await import('/shader.js')
      const renderer=new T.WebGLRenderer({alpha:true})
      renderer.setSize(64,64)
      const gl=renderer.getContext()
      const camera=new T.OrthographicCamera(-.5,.5,.5,-.5,.01,3)
      camera.position.z=1
      const scene=new T.Scene()
      scene.add(new T.HemisphereLight(0xffffff,0xffffff,2))
      const surface=new T.PlaneGeometry(1,1)
      // A stored map: its main color, a dark seam on the left and a light
      // stripe on the right.
      const db=await new Promise((resolve,reject)=>{
        const q=indexedDB.open('forma.library',1)
        q.onupgradeneeded=()=>{for(const key of ['projects','assets'])q.result.createObjectStore(key)}
        q.onsuccess=()=>resolve(q.result)
        q.onerror=()=>reject(q.error)
      })
      let serial=0
      const paint=async(main,seam,stripe)=>{
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=64
        const g=canvas.getContext('2d')
        g.fillStyle=main;g.fillRect(0,0,64,64)
        g.fillStyle=seam;g.fillRect(0,0,16,64)
        g.fillStyle=stripe;g.fillRect(48,0,16,64)
        const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))
        const id=(++serial).toString(16).padStart(64,'0')
        await new Promise((resolve,reject)=>{
          const t=db.transaction('assets','readwrite')
          t.objectStore('assets').put(bytes,id)
          t.oncomplete=resolve
          t.onerror=()=>reject(t.error)
        })
        return 'asset:'+id
      }
      const options={type:'projectGarment'}
      const flat={shader:'woven',roughness:1,weaveContrast:0,weaveNormalStrength:0,wrinkleStrength:0,
        tensionMode:false,mapScale:1}
      const material=createGarmentMaterial(flat,options)
      scene.add(new T.Mesh(surface,material))
      const pixels=new Uint8Array(64*64*4)
      const draw=settings=>{
        updateGarmentMaterial(material,{...flat,...settings},options)
        renderer.render(scene,camera)
        gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        const at=x=>Array.from(pixels.slice(4*(64*32+x),4*(64*32+x)+3))
        return {seam:at(8),main:at(32),stripe:at(56)}
      }
      const load=async settings=>{
        draw(settings)
        for(let i=0;i<200&&!garmentUniforms(material).g_colorMapSet.value;i++)await new Promise(r=>setTimeout(r,10))
        if(!garmentUniforms(material).g_colorMapSet.value)throw Error('Missing map')
        return draw(settings)
      }
      const tone='#572e37',colorMap=await paint(tone,'#2f161c','#d0a0a8')
      const undyed=await load({color:tone,colorMap,mapTone:tone})
      const map=await load({color:'#ffffff',colorMap})
      const green=draw({color:'#00a000',colorMap,mapTone:tone})
      const white=draw({color:'#ffffff',colorMap,mapTone:tone})
      const night=draw({color:'#000000',colorMap,mapTone:tone})
      // What a flat cloth of the dye looks like under the same light.
      const plain={green:draw({color:'#00a000'}),white:draw({color:'#ffffff'}),black:draw({color:'#000000'})}
      // A map with a channel of 0, whose tone is lifted to 1 of 255.
      const red=await paint('#500000','#280000','#a00000')
      const lifted=await load({color:'#000000',colorMap:red,mapTone:'#500101'})
      const glError=gl.getError()
      db.close();material.dispose();surface.dispose();renderer.dispose()
      return {undyed,map,green,white,night,plain,lifted,glError}
    })
    assert.deepEqual(errors,[])
    assert.equal(data.glError,0)
    const check=(a,b,what)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=3),what+' '+a+' '+b)
    for(const part of ['seam','main','stripe']){
      check(data.undyed[part],data.map[part],'undyed '+part)
      // Under a black dye no part of the map is left.
      check(data.night[part],data.plain.black[part],'night '+part)
      check(data.lifted[part],data.plain.black[part],'lifted '+part)
    }
    check(data.green.main,data.plain.green.main,'green')
    check(data.white.main,data.plain.white.main,'white')
    const sum=a=>a[0]+a[1]+a[2]
    for(const shot of [data.green,data.white]){
      assert.ok(sum(shot.seam)<sum(shot.main)-20,'seam '+shot.seam+' '+shot.main)
      assert.ok(sum(shot.stripe)>=sum(shot.main),'stripe '+shot.stripe+' '+shot.main)
    }
  }finally{await browser.close()}
})

if(process.env.CLOTH_WEBGL==='1')test('WebGL2 fabric coverage, lighting, maps and diagnostics',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage(),errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await fabricPage(page)
    const data=await page.evaluate(async()=>{
      const {T,shaderOptions,createGarmentMaterial,updateGarmentMaterial,garmentUniforms}=await import('/shader.js')
      const renderer=new T.WebGLRenderer({alpha:true})
      renderer.setSize(96,96)
      renderer.shadowMap.enabled=true
      const gl=renderer.getContext()
      const camera=new T.OrthographicCamera(-.05,.05,.05,-.05,.01,3)
      camera.position.z=.7
      const scene=new T.Scene(),key=new T.DirectionalLight(0xffebd2,2)
      key.position.set(1,3,3);key.castShadow=true
      scene.add(new T.HemisphereLight(0xffffff,0xffffff,1.2),key)
      const surface=new T.PlaneGeometry(.1,.1,2,2)
      const {uv,position}=surface.attributes
      for(let i=0;i<uv.count;i++)uv.setXY(i,.1*uv.getX(i),.1*uv.getY(i))
      const garment=createGarmentMaterial({shader:'hosiery'}),mesh=new T.Mesh(surface,garment)
      mesh.receiveShadow=true
      scene.add(mesh)
      const pixels=new Uint8Array(96*96*4)
      const state=(key,value)=>{
        const attr=surface.attributes[key]??new T.BufferAttribute(new Float32Array(position.count),1)
        attr.array.fill(value)
        attr.needsUpdate=true
        surface.setAttribute(key,attr)
      }
      let type
      const draw=(settings={shader:'hosiery'},diagnostic='none')=>{
        updateGarmentMaterial(garment,settings,{diagnostic,type})
        renderer.render(scene,camera)
        gl.readPixels(0,0,96,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        let alpha=0,hash=0
        for(let i=0;i<pixels.length;i++){
          if(i%4===3)alpha+=pixels[i]
          hash=(Math.imul(hash,31)+pixels[i])>>>0
        }
        return {alpha:alpha/(96*96),hash}
      }
      const presets=shaderOptions.map(([shader])=>draw({shader}))
      const wool={shader:'wool',woolFade:100}
      const woolSample=()=>{
        const {hash}=draw(wool)
        const red=y=>{
          let sum=0
          for(let x=0;x<96;x++)sum+=pixels[(96*y+x)*4]
          return sum/96
        }
        return {hash,hem:red(4),top:red(91),stripe:red(23)}
      }
      const gradient=woolSample()
      wool.rotation=90
      const across=woolSample()
      wool.woolStripe=true
      const striped=woolSample()
      wool.woolFuzz=0
      const flat=woolSample()
      const start=draw()
      state('strain',.85)
      const taut=draw(),disabled=draw({shader:'hosiery',tensionMode:false})
      state('strain',-.14)
      const gathered=draw()
      state('damage',1)
      const torn=draw()
      const charts=['strain','damage','contact'].map(k=>draw(undefined,k))
      state('strain',0);state('damage',0)
      const base=renderer.info.memory.textures
      const img=document.createElement('canvas');img.width=8;img.height=8
      const ctx=img.getContext('2d')
      ctx.fillStyle='#aaccee';ctx.fillRect(0,0,8,8)
      const uri=img.toDataURL(),maps={shader:'hosiery',colorMap:uri,normalMap:uri,opacityMap:uri}
      draw(maps)
      for(let i=0;i<100&&!garmentUniforms(garment).g_opacityMapSet.value;i++)await new Promise(r=>setTimeout(r,10))
      const mapped=draw(maps),afterLoad=renderer.info.memory.textures
      const restored=draw(),afterReset=renderer.info.memory.textures
      state('foot',1)
      const foot=draw()
      state('toeClearance',.006)
      const bridge=draw()
      state('strain',.85)
      const pulled=draw()
      state('damage',1)
      const opening=draw()
      // Isolate lengthwise response from the generic stretch and pearl terms.
      state('strain',0);state('damage',0);state('toeClearance',0)
      const ankle=new T.BufferAttribute(new Float32Array(position.count*3),3)
      for(let i=0;i<position.count;i++)ankle.setXYZ(i,8+1000*position.getX(i),89+1000*position.getY(i),45)
      surface.setAttribute('ankleRest',ankle)
      const knit={shader:'hosiery',pearlStrength:0}
      type='stocking'
      draw(knit)
      const knitSlots=garmentUniforms(garment)
      for(let i=0;i<150&&(!knitSlots.g_wrinkleMapSet.value||!knitSlots.g_weaveNormalMapSet.value);i++)await new Promise(r=>setTimeout(r,10))
      if(knitSlots.g_weaveNormalMap.value?.image.width!==1024)throw Error('Missing stocking weave')
      const atlas=garmentUniforms(garment).g_wrinkleMap.value
      const second=createGarmentMaterial({shader:'silk'},{type:'stocking',region:'toe'})
      const shared=atlas===garmentUniforms(second).g_wrinkleMap.value
      let releasedAtlas=0
      atlas.addEventListener('dispose',()=>releasedAtlas++)
      second.dispose()
      const smoothKnit=draw({...knit,wrinkleStrength:0})
      const noResponse=draw({...knit,tensionMode:false})
      const loose=draw(knit)
      const flipped=()=>{
        for(let i=0;i<position.count;i++)ankle.setY(i,-ankle.getY(i))
        ankle.needsUpdate=true
      }
      flipped()
      const opposite=draw(knit)
      flipped()
      state('waleStrain',-.21)
      const flexed=draw(knit)
      state('waleStrain',.14)
      const pointed=draw(knit)
      state('waleStrain',0);state('lift',.02)
      const lifted=draw(knit)
      // Compare folds at equal lift. Raised yarn retains its reflection.
      const smoothLifted=draw({...knit,wrinkleStrength:0})
      state('lift',0)
      const released=draw(knit)
      const authored={...knit,baseWrinkleMap:uri,wrinkleMap:uri}
      draw(authored)
      for(let i=0;i<100&&!garmentUniforms(garment).g_wrinkleMapSet.value;i++)await new Promise(r=>setTimeout(r,10))
      const overridden=garmentUniforms(garment).g_wrinkleMap.value!==atlas
      const authoredRest=draw(authored)
      state('waleStrain',-.21)
      const authoredBend=draw(authored)
      state('lift',.02)
      const authoredPull=draw(authored)
      state('waleStrain',.14)
      const authoredTaut=draw(authored)
      // Render both stripes across a pressed return, then change the grain
      // and unpick the trim. The two stripe centers stay fixed in rest mm.
      const grain=new T.BufferAttribute(new Float32Array(position.count*3),3)
      for(let i=0;i<position.count;i++)grain.setXYZ(i,uv.getX(i),uv.getX(i)*50,1)
      surface.setAttribute('pleatGrain',grain)
      state('edgeDistance',.21)
      const twill=createGarmentMaterial({shader:'woven'},{pleated:true})
      mesh.material=twill
      const skirt=(stripedHem,rotation)=>{
        updateGarmentMaterial(twill,{shader:'woven',color:'#33333c',stripeColor:'#aea7a4',stripedHem,rotation,weaveTiling:7.5,weaveContrast:.29})
        renderer.render(scene,camera)
        gl.readPixels(0,0,96,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        const red=(x,y)=>pixels[(y*96+x)*4]
        const avg=(x,y)=>Array.from({length:8},(_,i)=>red(x+i,y)).reduce((a,b)=>a+b)/8
        return {low:avg(9,8),high:avg(9,20),gap:avg(9,14),return:avg(49,8),hash:pixels.reduce((a,v)=>Math.imul(a,31)+v,0)}
      }
      const trim=skirt(true,0),turned=skirt(true,62),plain=skirt(false,0)
      twill.dispose()
      // The covered ankle can have just 70 microns of separation. Compare
      // that with a clearly separated reference and a true foreground mesh.
      state('lift',0);state('waleStrain',0)
      const stocking=createGarmentMaterial({shader:'hosiery',color:'#151520'},{type:'stocking',region:'leg'})
      mesh.material=stocking
      const skin=new T.Mesh(surface,new T.MeshBasicMaterial({color:0xffffff}))
      scene.add(skin)
      const lens=new T.PerspectiveCamera(.8,1,.01,1e7)
      const exposed=[]
      for(const angle of [-.65,.04,.42]){
        lens.position.set(6*Math.sin(angle),0,6*Math.cos(angle))
        lens.lookAt(0,0,0)
        function whitePixels(z){
          skin.position.z=z
          renderer.render(scene,lens)
          gl.readPixels(32,32,32,32,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          let white=0
          for(let i=0;i<32*32*4;i+=4)if(pixels[i]===255&&pixels[i+1]===255&&pixels[i+2]===255)white++
          return white
        }
        exposed.push([whitePixels(-.005),whitePixels(-.00007),whitePixels(.01)])
      }
      stocking.dispose();skin.material.dispose()
      const glError=gl.getError()
      garment.dispose();surface.dispose();renderer.dispose()
      return {smoothLifted,shared,releasedAtlas,noResponse,opposite,overridden,exposed,trim,turned,plain,authoredRest,authoredBend,authoredPull,authoredTaut,smoothKnit,loose,flexed,pointed,lifted,released,presets,start,taut,disabled,gathered,torn,charts,base,afterLoad,afterReset,mapped,restored,foot,bridge,pulled,opening,glError,gradient,across,striped,flat}
    })
    assert.deepEqual(errors,[])
    assert.equal(data.glError,0)
    for(const view of data.exposed)assert.deepEqual(view,[0,0,1024])
    for(const shot of [data.trim,data.turned]){
      assert.ok(Math.min(shot.low,shot.high)>shot.gap+45)
      assert.ok(shot.low>shot.return+15)
    }
    assert.notEqual(data.trim.hash,data.turned.hash)
    assert.ok(data.trim.low>data.plain.low+45)
    assert.equal(data.shared,true)
    assert.equal(data.releasedAtlas,1)
    assert.equal(data.overridden,true)
    assert.notEqual(data.opposite.hash,data.loose.hash)
    assert.deepEqual(data.noResponse,data.smoothKnit)
    assert.notEqual(data.authoredRest.hash,data.authoredBend.hash)
    assert.deepEqual(data.authoredPull,data.authoredTaut)
    assert.ok(data.loose.alpha>data.smoothKnit.alpha)
    assert.ok(data.flexed.alpha>data.loose.alpha)
    assert.deepEqual(data.pointed,data.smoothKnit)
    assert.deepEqual(data.lifted,data.smoothLifted)
    assert.notEqual(data.lifted.hash,data.smoothKnit.hash)
    assert.deepEqual(data.released,data.loose)
    assert.ok(data.presets.every(p=>p.alpha>1))
    assert.ok(data.gradient.top>data.gradient.hem+40)
    assert.ok(data.across.top>data.across.hem+40)
    assert.notEqual(data.gradient.hash,data.across.hash)
    assert.ok(data.striped.stripe>data.across.stripe+40)
    assert.notEqual(data.striped.hash,data.flat.hash)
    assert.equal(new Set(data.presets.map(p=>p.hash)).size,data.presets.length)
    assert.ok(data.taut.alpha<data.start.alpha*.65)
    assert.ok(data.gathered.alpha>data.start.alpha)
    assert.deepEqual(data.disabled,data.start)
    assert.equal(data.torn.alpha,0)
    assert.equal(new Set(data.charts.map(p=>p.hash)).size,3)
    assert.ok(data.charts.every(p=>p.alpha>254))
    assert.notEqual(data.mapped.hash,data.start.hash)
    assert.equal(data.afterLoad,data.base+2)
    assert.equal(data.afterReset,data.base)
    assert.deepEqual(data.restored,data.start)
    assert.ok(data.foot.alpha>data.start.alpha)
    assert.ok(data.bridge.alpha>data.foot.alpha)
    assert.ok(data.pulled.alpha<data.foot.alpha)
    assert.equal(data.opening.alpha,0)
  }finally{await browser.close()}
})
