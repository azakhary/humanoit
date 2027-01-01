import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Texture,DataTexture,RGBAFormat,FloatType,PerspectiveCamera,Vector3} from 'three'
import {EXRExporter} from 'three/addons/exporters/EXRExporter.js'
import {checkedBackground,checkedBackgroundAsset,readBackground,backgroundDefaults,panoramaDefaults,checkedCalibration} from '../../src/studio/background-settings.js'
import {decodeBackground,coverTransform,panoramaSize,rasterSize} from '../../src/studio/background-texture.js'
import {sceneBackground} from '../../src/studio/scene-background.js'
import {projectGroundRay,groundedLightPosition,panoramaSampleMatrix,hasSceneBackground,suspendSceneBackground} from '../../src/studio/ground-projection.js'
import {readBackgroundFov,setBackgroundFov} from '../../src/app/background-camera.js'
import {rememberLightProbe} from '../../src/studio/hdr-light-probe-cache.js'
import {setBackground,saveCalibration,currentCalibration} from '../../src/app/background-library.js'

const id=n=>n.toString(16).padStart(64,'0')
const file=(n=1,format='hdr')=>({id:id(n),name:'test.'+format,format,size:16,width:64,height:32})
const hdr=()=>{
  const head=new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n')
  const data=new Uint8Array([...head,...Array.from({length:8},()=>[128,64,32,129]).flat()])
  return data
}
test('background validation rejects unsafe asset references and invalid mode-specific settings',()=>{
  const asset=file(),image=file(2,'png')
  assert.throws(()=>checkedBackgroundAsset({...asset,id:'C:/private.hdr'}),/attachment/)
  assert.throws(()=>checkedBackground({mode:'image',id:image.id,lighting:true},image),/require a panorama/)
  assert.throws(()=>checkedBackground({mode:'panorama',id:asset.id,rotation:181},asset),/rotation/)
  assert.throws(()=>checkedBackground({mode:'panorama',id:asset.id,projection:'mesh'},asset),/projection/)
  assert.throws(()=>checkedBackground({mode:'panorama',id:asset.id,roll:91},asset),/roll/)
  assert.throws(()=>checkedBackground({mode:'image',id:image.id,placementXMeters:1},image),/Ground calibration/)
  assert.throws(()=>checkedBackground({mode:'panorama',id:asset.id,cameraHeightMeters:-1},asset),/cameraHeightMeters/)
})
test('scene state retains valid attachment metadata and rejects inconsistent or oversize data',()=>{
  const asset=file(),settings={...backgroundDefaults,id:asset.id,mode:'panorama',lighting:true}
  const loaded={look:{sceneBackground:settings},attachments:{sceneBackground:asset}}
  assert.deepEqual(readBackground(loaded),{...settings,...panoramaDefaults,lightingIntensity:200,lightingVersion:2,asset})
  assert.throws(()=>checkedBackground(settings,{...asset,id:id(2)}),/selection/)
  assert.equal(checkedBackgroundAsset({...asset,width:16384,height:8192}).width,16384)
  assert.throws(()=>checkedBackgroundAsset({...asset,width:32768,height:16384}),/16384/)
  assert.throws(()=>checkedBackground({...settings,mode:'image'},asset),/selection/)
  assert.deepEqual(readBackground({look:{backdrop:'#abcdef'},attachments:{}}),{mode:'solid',color:'#abcdef'})
})
test('new panoramas use 100% on the half-gain scale, migrate legacy settings once, retain 25% contact shadow',()=>{
  const asset=file()
  const next=checkedBackground({id:asset.id,mode:'panorama'},asset)
  assert.equal(next.lightingIntensity,100)
  assert.equal(next.lightingVersion,2)
  assert.equal(next.groundShadowStrength,25)
  assert.equal(next.lighting,false)
  const {lightingVersion,...old}=next
  const legacy=checkedBackground({...old,lighting:true,lightingIntensity:65,groundShadowStrength:65},asset,{stored:true})
  assert.equal(legacy.lightingIntensity,130)
  assert.equal(checkedBackground(legacy,asset,{stored:true}).lightingIntensity,130)
  assert.equal(checkedBackground({...old,lightingIntensity:200},asset,{stored:true}).lightingIntensity,300)
  assert.equal(checkedBackground({...next,lightingIntensity:300},asset).lightingIntensity,300)
  assert.throws(()=>checkedBackground({...next,lightingIntensity:301},asset),/lightingIntensity/)
  const {placementXMeters,placementYMeters,pitch,roll,...legacySettings}=old
  const legacyRecord={version:1,id:asset.id,settings:{...legacySettings,lightingIntensity:50}}
  const migrated=checkedCalibration(legacyRecord,asset)
  assert.equal(migrated.version,3)
  assert.equal(migrated.settings.lightingIntensity,100)
  assert.deepEqual(checkedCalibration(migrated,asset),migrated)
  assert.throws(()=>checkedCalibration({...legacyRecord,settings:{...old,lightingIntensity:201}},asset),/legacy environment/)
  assert.equal(legacy.groundShadowStrength,65)
  assert.equal(legacy.lighting,true)
  const image=file(2,'png')
  assert.equal(checkedBackground({id:image.id,mode:'image'},image).lightingIntensity,100)
  assert.throws(()=>checkedBackground({id:image.id,mode:'image',lightingIntensity:65},image),/require a panorama/)
})
test('grounded projects and calibrations predating cast shadows keep their original lighting',()=>{
  const asset=file()
  const recent=checkedBackground({id:asset.id,mode:'panorama',lighting:true,projection:'grounded'},asset)
  assert.equal(recent.hdriShadowQuality,'medium')
  const {hdriShadowQuality,hdriShadowResolution,hdriShadowStrength,hdriShadowSoftness,...legacy}=recent
  const project={look:{sceneBackground:legacy},attachments:{sceneBackground:asset}}
  assert.equal(readBackground(project).hdriShadowQuality,'off')
  for(const version of [1,2,3]){
    const settings={...legacy}
    if(version===1)delete settings.lightingVersion
    const restored=checkedCalibration({version,id:asset.id,settings},asset)
    assert.equal(restored.settings.hdriShadowQuality,'off')
    assert.equal(restored.settings.lightingIntensity,version===1?200:100)
    assert.deepEqual(checkedCalibration(restored,asset),restored)
  }
  project.look.sceneBackground=recent
  assert.equal(readBackground(project).hdriShadowQuality,'medium')
})
test('HDR and EXR decode synthetic panoramas, reject malformed or excessive dimensions',async()=>{
  const raw=hdr()
  assert.deepEqual(panoramaSize(raw,'hdr'),{width:4,height:2})
  const decoded=await decodeBackground(raw,'hdr',4096)
  assert.equal(decoded.width,4)
  assert.equal(decoded.texture.flipY,true)
  decoded.texture.dispose()
  const exrSource=new DataTexture(new Float32Array(4*2*4).fill(.5),4,2,RGBAFormat,FloatType)
  const exr=await new EXRExporter().parse(exrSource)
  assert.deepEqual(panoramaSize(exr,'exr'),{width:4,height:2})
  const decodedEXR=await decodeBackground(exr,'exr',4096)
  assert.equal(decodedEXR.height,2)
  assert.equal(decodedEXR.texture.flipY,false)
  decodedEXR.texture.dispose();exrSource.dispose()
  await assert.rejects(decodeBackground(new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 9999 +X 19998\n'),'hdr',4096),/16384/)
  await assert.rejects(decodeBackground(Uint8Array.of(0,1,2),'exr',4096),/EXR/)
})
test('cover crop does not stretch and preserves full-camera registration',()=>{
  assert.deepEqual(coverTransform(100,50,100,100),{x:.5,y:1,u:.25,v:0})
  assert.deepEqual(coverTransform(100,50,50,100,{enabled:true,fullWidth:100,fullHeight:100,width:50,height:100,offsetX:50,offsetY:0}),
    {x:.25,y:1,u:.5,v:0})
})
const waitReflection=()=>new Promise(resolve=>setImmediate(resolve))
const fakeReflections={generate:async()=>({texture:new DataTexture(new Uint16Array(4),1,1)}),cancel(){},dispose(){}}
test('cast analysis waits for reflections, shares work and discards late results after disabling',async t=>{
  const asset=file(80),scene=new Scene(),canvas=new EventTarget(),jobs=[],states=[]
  const probe={version:2,regions:[[[1,.6,.8,0]]],ambient:[]}
  const settings=checkedBackground({id:asset.id,mode:'panorama',projection:'grounded',lighting:true},asset)
  let finishReflection,refreshes=0
  const manager=sceneBackground(scene,{domElement:canvas,capabilities:{maxTextureSize:4096}},{
    reflections:{...fakeReflections,generate:()=>new Promise(resolve=>{finishReflection=resolve})},
    generateProbe(){
      const job={cancelled:false,cancel:()=>{job.cancelled=true}}
      job.promise=new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}))
      jobs.push(job);return job
    },
    onShadowReady:()=>refreshes++
  })
  t.after(()=>manager.dispose())
  manager.watchShadowStatus(state=>states.push(state))
  manager.adoptDecoded(asset,{texture:new DataTexture(),width:64,height:32,bytes:1024})
  manager.apply(settings)
  await waitReflection()
  assert.equal(await manager.getLightProbe(asset.id),null)
  assert.equal(jobs.length,0)
  finishReflection(await fakeReflections.generate())
  await waitReflection()
  assert.equal(jobs.length,1)
  assert.equal(states.at(-1),'pending')
  const pending=manager.getLightProbe(asset.id)
  manager.apply({...settings,rotation:30})
  assert.equal(manager.getLightProbe(asset.id),pending)
  manager.apply({...settings,hdriShadowQuality:'off'})
  assert.equal(jobs[0].cancelled,true)
  jobs[0].resolve(probe)
  assert.equal(await pending,null)
  assert.equal(states.at(-1),'off')
  assert.equal(refreshes,0)
  for(const change of [{lightingIntensity:0},{brightness:0},{projection:'infinite'},{hdriShadowStrength:0}]){
    manager.apply({...settings,...change})
    assert.equal(await manager.getLightProbe(asset.id),null)
    assert.equal(manager.shadowSetup(),null)
  }
  manager.apply(settings,1024,false)
  assert.equal(jobs.length,1,'hidden floor and disabled dynamic shadows skip extraction')
  manager.apply(settings)
  jobs[1].reject(Error('synthetic probe failure'))
  await waitReflection()
  assert.equal(states.at(-1),'failed')
  manager.apply({...settings,pitch:5})
  assert.equal(jobs.length,2,'ordinary edits must not retry a failed worker')
  assert.ok(scene.environment,'a failed probe preserves reflections')
  manager.apply({...settings,lighting:false});manager.apply(settings)
  assert.equal(jobs.length,3)
  canvas.dispatchEvent(new Event('webglcontextlost'))
  assert.equal(jobs[2].cancelled,true)
  assert.equal(states.at(-1),'off')
  assert.equal(manager.shadowSetup(),null)
})
test('shadow setup repositions cached light sources for placement and dome calibration',async t=>{
  const asset=file(78),scene=new Scene(),texture=new DataTexture()
  let stored,reflectionCalls=0
  globalThis.localStorage={getItem:()=>stored,setItem:(_,value)=>{stored=value}}
  t.after(()=>delete globalThis.localStorage)
  rememberLightProbe(asset.id,{version:2,regions:[[[1,.6,.8,0]]],ambient:[]})
  const manager=sceneBackground(scene,{capabilities:{maxTextureSize:4096}},{
    reflections:{...fakeReflections,generate:async(...args)=>{reflectionCalls++;return fakeReflections.generate(...args)}},
    decode:async()=>({texture,width:64,height:32,bytes:1024})
  })
  t.after(()=>manager.dispose())
  await manager.prepare(asset,async()=>new Uint8Array(16))
  const settings={...backgroundDefaults,...panoramaDefaults,id:asset.id,mode:'panorama',projection:'grounded',lighting:true,hdriShadowQuality:'high'}
  manager.apply(settings,1024)
  await waitReflection()
  const base=manager.shadowSetup().samples[0]
  const moved={...settings,placementXMeters:2,placementYMeters:-3,groundOffsetMeters:.4}
  manager.apply(moved,1024)
  const next=manager.shadowSetup().samples[0]
  assert.ok(new Vector3(...next.direction).distanceTo(new Vector3(...base.direction))<1e-10)
  assert.notDeepEqual(next.localDirection,base.localDirection)
  assert.equal(next.weight,base.weight)
  assert.ok(new Vector3(...next.position).distanceTo(new Vector3(...base.position).add(new Vector3(-2,.4,3)))<1e-10)
  assert.equal(manager.shadowSetup().ground,.4)
  const scaled={...moved,radiusMeters:16,rotation:90}
  manager.apply(scaled,1024)
  const changed=manager.shadowSetup(true).samples[0]
  assert.ok(new Vector3(...changed.position).distanceTo(groundedLightPosition(changed.direction,scaled))<1e-10)
  assert.notDeepEqual(changed.direction,next.direction)
  assert.equal(reflectionCalls,1,'placement must not regenerate the cached global environment map')
})
test('local map replaces global IBL, reuses it for exposure edits and invalidates on geometry changes',async t=>{
  const asset=file(80),scene=new Scene(),texture=new DataTexture()
  let calls=0,globalCalls=0,released=0
  const renderer={capabilities:{maxTextureSize:4096},isWebGLRenderer:true,extensions:{has:()=>true}}
  const manager=sceneBackground(scene,renderer,{
    reflections:{...fakeReflections,generate:async(...args)=>{globalCalls++;return fakeReflections.generate(...args)}},
    decode:async()=>({texture,width:64,height:32,bytes:1024}),
    generateLocalEnvironment(_projection,gl,origin,width){
      assert.equal(gl,renderer);assert.deepEqual(origin,[0,.95,0]);assert.equal(width,64)
      calls++
      return {texture:new Texture(),dispose(){released++}}
    }
  })
  t.after(()=>manager.dispose())
  await manager.prepare(asset,async()=>new Uint8Array(16))
  const settings={...backgroundDefaults,...panoramaDefaults,id:asset.id,mode:'panorama',projection:'grounded',lighting:true,
    hdriShadowQuality:'off',rotation:30}
  manager.apply(settings,1024);await waitReflection()
  const global=scene.environment
  const waitLocal=async count=>{
    for(let i=0;i<50&&calls<count;i++)await new Promise(r=>setTimeout(r,10))
    assert.equal(calls,count)
  }
  await waitLocal(1)
  const first=scene.environment
  assert.notEqual(first,global);assert.equal(scene.environmentRotation.y,0)
  manager.apply({...settings,brightness:50},1024)
  assert.equal(scene.environment,first)
  manager.apply({...settings,placementXMeters:1},1024)
  assert.equal(scene.environment,global);assert.equal(released,1)
  manager.apply({...settings,placementXMeters:2},1024)
  await waitLocal(2)
  assert.notEqual(scene.environment,first);assert.equal(globalCalls,1)
  manager.apply({...settings,projection:'infinite'},1024)
  assert.equal(scene.environment,global);assert.equal(released,2)
  assert.ok(Math.abs(scene.environmentRotation.y-Math.PI/6)<1e-9)
  manager.apply(settings,1024)
  manager.apply({...settings,projection:'infinite'},1024)
  await new Promise(r=>setTimeout(r,150))
  assert.equal(calls,2,'obsolete local jobs must not render')
})
test('playback preserves the selected shadow resolution and all distinct available samples',async t=>{
  const asset=file(79),scene=new Scene(),texture=new DataTexture()
  let stored
  globalThis.localStorage={getItem:()=>stored,setItem:(_,value)=>{stored=value}}
  t.after(()=>delete globalThis.localStorage)
  // 64 distinct emitters exercise the full Ultra budget, not just the
  // usual two-source scenes that could hide an accidental 8-source cap.
  rememberLightProbe(asset.id,{version:2,ambient:[],regions:Array.from({length:64},(_,i)=>{
    const a=2*Math.PI*i/64,e=1/64
    return [[e,.6*Math.cos(a)*e,.8*e,.6*Math.sin(a)*e]]
  })})
  const manager=sceneBackground(scene,{capabilities:{maxTextureSize:4096}},{reflections:fakeReflections,
    decode:async()=>({texture,width:64,height:32,bytes:1024})})
  t.after(()=>manager.dispose())
  await manager.prepare(asset,async()=>new Uint8Array(16))
  const settings={...backgroundDefaults,...panoramaDefaults,id:asset.id,mode:'panorama',projection:'grounded',lighting:true}
  manager.apply(settings,1024);await waitReflection()
  assert.equal(manager.shadowSetup().resolution,1024)
  assert.equal(manager.shadowSetup().samples.length,8)
  for(const [quality,count] of [['low',4],['medium',8],['high',16],['ultra',64]])for(const resolution of [256,512,1024,2048]){
    manager.apply({...settings,hdriShadowQuality:quality,hdriShadowResolution:resolution},1024)
    const still=manager.shadowSetup(),motion=manager.shadowSetup(true)
    assert.equal(still.samples.length,count)
    assert.equal(still.resolution,resolution)
    assert.deepEqual(motion,{...still,stabilizeBounds:true})
    assert.equal(still.stabilizeBounds,false)
  }
  manager.apply({...settings,hdriShadowQuality:'off'},1024)
  assert.equal(manager.shadowSetup(true),null)
})
test('bounded texture cache, coupled HDRI brightness and illumination, switching back to preset',async()=>{
  const scene=new Scene(),disposed=[],loads=[]
  const manager=sceneBackground(scene,{domElement:{width:100,height:100},capabilities:{maxTextureSize:4096}},{
    reflections:fakeReflections,
    decode:async(raw,format)=>{
      const texture=format==='hdr'?new DataTexture():new Texture()
      texture.addEventListener('dispose',()=>disposed.push(raw[0]))
      loads.push(raw[0]);return {texture,width:64,height:32,bytes:16*1024*1024}
    }
  })
  const read=async id=>new Uint8Array(16).fill(parseInt(id,16))
  const select=async (n,format='hdr',lighting=false)=>{
    const asset=file(n,format)
    await manager.prepare(asset,read)
    manager.apply({...backgroundDefaults,id:asset.id,mode:format==='hdr'?'panorama':'image',lighting,rotation:format==='hdr'?90:0})
    await waitReflection()
  }
  await select(1,'hdr',true);assert.ok(scene.environment);assert.notEqual(scene.background,scene.environment)
  assert.equal(scene.backgroundRotation.y,Math.PI/2)
  assert.equal(scene.environmentIntensity,.5)
  const texture=scene.environment
  for(const [brightness,lightingIntensity,expected] of [[100,100,.5],[50,100,.25],[200,100,1],[100,300,1.5],[200,300,3],[50,50,.125],[0,300,0],[200,0,0]]){
    manager.apply({...backgroundDefaults,id:id(1),mode:'panorama',lighting:true,brightness,lightingIntensity})
    assert.equal(scene.environment,texture)
    assert.equal(scene.backgroundIntensity,brightness/100)
    assert.ok(Math.abs(scene.environmentIntensity-expected)<1e-12)
  }
  await select(1,'hdr',false);assert.equal(loads.length,1);assert.equal(scene.environment,null)
  assert.equal(scene.environmentIntensity,1)
  await select(2,'png');manager.frame(new PerspectiveCamera())
  manager.apply({...backgroundDefaults,id:id(2),mode:'image',brightness:0})
  assert.equal(scene.environment,null)
  assert.equal(scene.environmentIntensity,1)
  assert.equal(scene.backgroundIntensity,0)
  assert.equal(scene.background.repeat.x,.5);assert.equal(scene.background.offset.x,.25)
  for(let n=3;n<=6;n++)await select(n)
  assert.ok(disposed.length>=2)
  manager.apply(null);assert.equal(scene.background,null);assert.equal(scene.environment,null)
  manager.dispose();assert.equal(disposed.length,6)
})
test('selection rejects unknown/stale assets before editing, prepares one undoable update',async()=>{
  const asset=file(),state={look:{},attachments:{}}
  let prepares=0,edits=0
  const ctx={s:state,stage:{background:{prepare:async()=>{prepares++}}},edit(fn,phase){assert.equal(phase,'commit');fn(state);edits++}}
  const options={list:async()=>[asset],guard:()=>{},calibration:async()=>null}
  await assert.rejects(setBackground(ctx,{mode:'image',id:asset.id},options),/matching/)
  assert.equal(edits,0)
  const first=await setBackground(ctx,{mode:'panorama',id:asset.id,rotation:10},options)
  assert.equal(first.lightingIntensity,100)
  assert.equal(first.lightingVersion,2)
  assert.equal(first.groundShadowStrength,25)
  assert.equal(first.lighting,false)
  assert.equal(edits,1);assert.equal(prepares,1)
  const expected=structuredClone(first)
  await setBackground(ctx,{mode:'panorama',id:asset.id,rotation:20,expected},options)
  assert.equal(state.look.sceneBackground.rotation,20)
  await assert.rejects(setBackground(ctx,{mode:'preset',expected},options),/changed/)
  await setBackground(ctx,{mode:'solid',color:'#aabbcc'},options)
  assert.equal(state.attachments.sceneBackground,undefined);assert.equal(state.look.backdrop,'#aabbcc')
  assert.equal(edits,3)
})

test('raster headers reject excessive dimensions before native decoding',async()=>{
  const png=Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,1,0,0,0,0,128)
  assert.deepEqual(rasterSize(png,'png'),{width:256,height:128})
  const jpeg=Uint8Array.of(255,216,255,192,0,8,8,0,128,1,0,1)
  assert.deepEqual(rasterSize(jpeg,'jpg'),{width:256,height:128})
  const big=png.slice();new DataView(big.buffer).setUint32(16,20000)
  await assert.rejects(decodeBackground(big,'png',8192),/dimensions/)
})

test('grounded ray projection responds to camera translation and intersects a finite floor',()=>{
  const settings={...panoramaDefaults,projection:'grounded'}
  const h=settings.cameraHeightMeters
  const ray=(p,d)=>projectGroundRay(p,d,settings)
  assert.ok(ray([0,h,0],[0,0,-1]).distanceTo(ray([0,h,0],[0,0,-4]))<1e-10)
  const a=ray([0,h,0],[0,-1,-1]),b=ray([1,h,0],[0,-1,-1])
  assert.ok(Math.abs(a.y+Math.SQRT1_2)<1e-10)
  assert.ok(b.x>.2)
  assert.ok(ray([0,h,2],[0,-1,-1]).distanceTo(a)>.4)
  assert.ok(ray([0,h,0],[0,1,0]).y>.99)
  assert.ok(ray([0,h,12],[0,0,-1]).z<-.99)
  assert.ok(ray([0,-1,0],[0,0,-1]).z<-.99)
})
test('grounded mesh renders prior to characters, uses camera matrices and is hidden/restored for transparency',async()=>{
  const scene=new Scene(),texture=new DataTexture()
  const manager=sceneBackground(scene,{capabilities:{maxTextureSize:4096}},{
    reflections:fakeReflections,
    decode:async()=>({texture,width:64,height:32,bytes:1024})
  })
  const asset=file()
  await manager.prepare(asset,async()=>new Uint8Array(16))
  const settings={...backgroundDefaults,...panoramaDefaults,id:asset.id,mode:'panorama',projection:'grounded',lighting:true}
  manager.apply(settings)
  await waitReflection()
  const lighting=scene.environment
  assert.ok(lighting)
  const mesh=scene.children.find(o=>o.name==='Grounded panorama')
  assert.ok(mesh.visible&&mesh.renderOrder<0&&!mesh.frustumCulled&&!mesh.material.depthTest&&!mesh.material.depthWrite)
  assert.equal(scene.background,null);assert.equal(scene.environment,lighting)
  assert.equal(scene.environmentIntensity,.5)
  manager.apply({...settings,lightingIntensity:300})
  assert.equal(scene.environmentIntensity,1.5)
  manager.apply({...settings,lightingIntensity:300,brightness:50})
  assert.equal(scene.environmentIntensity,.75)
  assert.equal(mesh.material.uniforms.brightness.value,.5)
  manager.apply({...settings,lighting:false,brightness:50})
  assert.equal(scene.environment,null)
  assert.equal(mesh.material.uniforms.brightness.value,.5)
  manager.apply(settings)
  assert.equal(mesh.material.uniforms.height.value,1.55)
  const oriented={...settings,placementXMeters:1.5,placementYMeters:-.8,rotation:35,pitch:15,roll:-9}
  manager.apply(oriented)
  assert.deepEqual(mesh.material.uniforms.placement.value.toArray(),[1.5,-.8])
  assert.deepEqual(mesh.material.uniforms.panoramaRotation.value.elements,panoramaSampleMatrix(oriented).elements)
  assert.deepEqual(scene.environmentRotation.toArray(),scene.backgroundRotation.toArray())
  assert.equal(scene.environmentRotation.order,'YXZ')
  manager.apply(settings)
  const camera=new PerspectiveCamera(75,1,.2,1)
  camera.position.set(0,1,3);camera.updateMatrixWorld()
  mesh.onBeforeRender(null,scene,camera)
  assert.deepEqual(mesh.material.uniforms.invProjection.value.elements,camera.projectionMatrixInverse.elements)
  assert.equal(mesh.material.uniforms.nearPlane.value,.2)
  assert.ok(hasSceneBackground(scene))
  const restore=suspendSceneBackground(scene)
  assert.equal(hasSceneBackground(scene),false);assert.equal(scene.environment,lighting)
  const nested=suspendSceneBackground(scene);nested();assert.equal(mesh.visible,false)
  restore();assert.ok(mesh.visible)
  manager.apply({...settings,projection:'infinite'})
  assert.equal(mesh.visible,false);assert.equal(scene.background,texture)
  manager.dispose();assert.equal(scene.children.length,0)
})
test('calibration is tied to exact panorama bytes; recalls are explicit or on asset selection',async()=>{
  const asset=file(),other=file(2),state={look:{},attachments:{}}
  const saved=new Map()
  const ctx={s:state,stage:{background:{prepare:async()=>{}}},edit(fn){fn(state)}}
  const opts={list:async()=>[asset,other],calibration:async a=>saved.get(a.id)??null}
  const select=(id,extra={})=>setBackground(ctx,{mode:'panorama',id,...extra},opts)
  await select(asset.id,{projection:'grounded',cameraHeightMeters:1.2,radiusMeters:5,lighting:true,lightingIntensity:92,groundShadowStrength:48,placementXMeters:1.2,placementYMeters:-.4,pitch:3,roll:-2})
  const record=currentCalibration(ctx)
  const persisted=await saveCalibration(ctx,{}, {read:opts.calibration,write:async(a,r)=>{saved.set(a.id,r);return r}})
  assert.deepEqual(record,persisted)
  assert.deepEqual(checkedCalibration(JSON.parse(JSON.stringify(record)),asset),record)
  assert.throws(()=>checkedCalibration(record,other),/match/)
  assert.throws(()=>checkedCalibration({...record,settings:{...record.settings,radiusMeters:0}},asset),/radius/)
  assert.throws(()=>checkedCalibration({...record,settings:{...record.settings,radiusMeters:null}},asset),/missing/)
  await select(asset.id,{brightness:50});assert.equal(saved.get(asset.id).settings.brightness,100)
  await select(other.id);assert.equal(state.look.sceneBackground.projection,'infinite')
  assert.equal(state.look.sceneBackground.lightingIntensity,100)
  assert.equal(state.look.sceneBackground.groundShadowStrength,25)
  await select(asset.id,{brightness:90});assert.equal(state.look.sceneBackground.projection,'grounded')
  assert.equal(state.look.sceneBackground.brightness,90)
  assert.equal(state.look.sceneBackground.radiusMeters,5)
  assert.equal(state.look.sceneBackground.lightingIntensity,92)
  assert.equal(state.look.sceneBackground.groundShadowStrength,48)
  await select(asset.id,{useCalibration:true});assert.deepEqual(state.look.sceneBackground,record.settings)
  await assert.rejects(select(other.id,{useCalibration:true}),/No saved calibration/)
  assert.equal(state.look.sceneBackground.id,asset.id)
  const metadata={title:'Synthetic courtyard',author:'Test',license:'CC0-1.0',source:'https://example.test/scene',tags:['outdoor','day']}
  const io={read:opts.calibration,write:async(a,r)=>{saved.set(a.id,r);return r}}
  const withMetadata=await saveCalibration(ctx,{metadata},io)
  assert.deepEqual(withMetadata.metadata,metadata)
  await select(asset.id,{pitch:12})
  const updated=await saveCalibration(ctx,{},io)
  assert.deepEqual(updated.metadata,metadata)
  assert.equal(updated.settings.pitch,12)
  assert.deepEqual((await saveCalibration(ctx,{metadata:{}},io)).metadata,{})
  assert.throws(()=>checkedCalibration({...record,metadata:{tags:['x'.repeat(49)]}},asset),/metadata/)
  assert.throws(()=>checkedCalibration({...record,metadata:{script:'x'}},asset),/metadata/)
  const {placementXMeters,placementYMeters,pitch,roll,...v2Settings}=record.settings
  const v2=checkedCalibration({version:2,id:asset.id,settings:v2Settings},asset)
  assert.equal(v2.version,3)
  for(const key of ['placementXMeters','placementYMeters','pitch','roll'])assert.equal(v2.settings[key],0)
  assert.equal(v2.settings.lightingIntensity,record.settings.lightingIntensity)
})

test('background FOV slider edits the project lens live without rebuilding the scene',()=>{
  const stages=[],edits=[],calls=[]
  const ctx={s:{camera:{focal:44,near:1,far:0,speed:1,ortho:false}},body:{},
    stage:{camera:{aspect:2},cropGate:1,setOptics:c=>stages.push({...c})},
    view:{stop:()=>calls.push('stop')},updateView:()=>calls.push('view'),
    edit(fn,phase,options){edits.push({phase,options});fn(ctx.s)}}
  assert.ok(readBackgroundFov(ctx)>0)
  setBackgroundFov(ctx,55,'drag')
  assert.equal(readBackgroundFov(ctx),55)
  assert.equal(stages[0].fov,55)
  setBackgroundFov(ctx,75,'end')
  assert.deepEqual(ctx.s.camera,{fov:75,near:1,far:0,speed:1,ortho:false})
  assert.deepEqual(edits.map(x=>x.phase),['drag','end'])
  assert.ok(edits.every(x=>x.options.scene===false))
  assert.deepEqual(calls,['stop','view','stop','view'])
  assert.equal(stages[1].fov,75)
  assert.throws(()=>setBackgroundFov(ctx,171),/between/)
  ctx.loading=true
  setBackgroundFov(ctx,80)
  assert.equal(readBackgroundFov(ctx),75)
})

test('character placement equals camera translation relative to photo; angle adjustments preserve legacy yaw',()=>{
  const base={...panoramaDefaults},origin=[.2,1.55,1],direction=[.1,-.8,-1]
  const shifted=projectGroundRay(origin,direction,{...base,placementXMeters:1.25,placementYMeters:-.4})
  assert.ok(shifted.distanceTo(projectGroundRay([1.45,1.55,.6],direction,base))<1e-10)
  const apply=(v,settings)=>new Vector3(...v).applyMatrix3(panoramaSampleMatrix(settings))
  assert.ok(apply([1,0,0],{rotation:90}).distanceTo(new Vector3(0,0,1))<1e-10)
  assert.ok(apply([0,0,1],{pitch:90}).distanceTo(new Vector3(0,1,0))<1e-10)
  assert.ok(apply([1,0,0],{roll:90}).distanceTo(new Vector3(0,-1,0))<1e-10)
})
