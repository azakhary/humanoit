import test from 'node:test'
import assert from 'node:assert/strict'
import {DataTexture,Scene} from 'three'
import {checkedBackground,checkedCalibration} from '../../src/studio/background-settings.js'
import {defaultRoom} from '../../src/studio/room-geometry.js'
import {embedHdrScene,readEmbeddedHdrScene,hdrPixelDigest,verifiedEmbeddedLightProbe} from '../../src/studio/hdr-scene-metadata.js'
import {sceneBackground} from '../../src/studio/scene-background.js'
import {validLightProbe} from '../../src/studio/hdr-light-probe.js'

const encoder=new TextEncoder()
const pixels=new Uint8Array(Array(8).fill([128,64,32,129]).flat())
const fixture=(padding=0,newline='\n')=>new Uint8Array([
  ...encoder.encode(['#?RADIANCE','FORMAT=32-bit_rle_rgbe',...Array(padding).fill('# '+'a'.repeat(97)),'','-Y 2 +X 4',''].join(newline)),
  ...pixels
])
const asset=raw=>({id:'a'.repeat(64),name:'synthetic.hdr',format:'hdr',size:raw.length,width:4,height:2})

test('legacy Dome scenes keep the upstream Off migration; new Room scenes retain Medium',()=>{
  const a=asset(fixture())
  const dome={id:a.id,mode:'panorama',projection:'grounded'}
  assert.equal(checkedBackground(dome,a,{stored:true}).hdriShadowQuality,'off')
  assert.equal(checkedBackground(dome,a).hdriShadowQuality,'medium')
  assert.equal(checkedBackground({...dome,hdriShadowQuality:'high'},a,{stored:true}).hdriShadowQuality,'high')
  const room=checkedBackground({...dome,projection:'room'},a,{stored:true})
  assert.equal(room.hdriShadowQuality,'medium')
  assert.ok(room.room)
})

test('single-pass Room export accounts for all header blocks before omitting the optional probe',async()=>{
  const raw=fixture(610,'\r\n'),a=asset(raw)
  const settings=checkedBackground({id:a.id,mode:'panorama',projection:'room',room:{...defaultRoom(),ceilingEnabled:true},
    lighting:true,hdriShadowQuality:'high',hdriShadowResolution:2048},a)
  const record=checkedCalibration({version:3,id:a.id,settings},a)
  // A valid, relatively large synthetic light probe. The original HDR fits,
  // and all three authored blocks fit, but adding the cache must not.
  const cells=Array.from({length:128},(_,i)=>{
    const angle=i/128*2*Math.PI,e=1/128
    return [e,.6*e*Math.cos(angle),.8*e,.6*e*Math.sin(angle)]
  })
  const probe={version:2,regions:[cells],ambient:[],pixelDigest:await hdrPixelDigest(raw)}
  assert.ok(validLightProbe(probe))
  const small=fixture(),smallAsset=asset(small)
  const smallRecord={...record,id:smallAsset.id,settings:{...record.settings,id:smallAsset.id}}
  assert.ok(await verifiedEmbeddedLightProbe(embedHdrScene(small,smallAsset,smallRecord,{...probe,pixelDigest:await hdrPixelDigest(small)})))
  const saved=embedHdrScene(raw,a,record,probe)
  assert.equal(await verifiedEmbeddedLightProbe(saved),null)
  assert.equal(await hdrPixelDigest(saved),probe.pixelDigest)
  assert.deepEqual(saved.slice(-pixels.length),pixels)
  const restored=readEmbeddedHdrScene(saved).settings
  assert.equal(restored.projection,'room')
  assert.deepEqual(restored.room,record.settings.room)
  assert.equal(restored.hdriShadowQuality,'high')
  assert.equal(restored.hdriShadowResolution,2048)
  assert.deepEqual(embedHdrScene(saved,asset(saved),record),saved)
})

test('Room shadow extraction waits for reflections and follows rendering-profile gating',async t=>{
  const a=asset(fixture()),scene=new Scene()
  const probe={version:2,regions:[[[1,.6,.8,0]]],ambient:[]}
  const frame=()=>new Promise(resolve=>setImmediate(resolve))
  let finishReflection,finishProbe,probeCalls=0,cancellations=0
  const manager=sceneBackground(scene,{capabilities:{maxTextureSize:4096}},{
    reflections:{generate:()=>new Promise(resolve=>{finishReflection=resolve}),cancel(){},dispose(){}},
    generateProbe(){
      probeCalls++
      let rejectProbe
      const promise=new Promise((resolve,reject)=>{finishProbe=resolve;rejectProbe=reject})
      return {promise,cancel(){cancellations++;rejectProbe(new DOMException('superseded','AbortError'))}}
    }
  })
  t.after(()=>manager.dispose())
  const texture=new DataTexture(new Uint16Array(32),4,2)
  manager.adoptDecoded(a,{texture,width:4,height:2,bytes:64})
  const settings=checkedBackground({id:a.id,mode:'panorama',projection:'room',room:{...defaultRoom(),ceilingEnabled:true},
    lighting:true,hdriShadowQuality:'medium'},a)
  manager.apply(settings,1024)
  await frame()
  assert.equal(probeCalls,0)
  assert.equal(manager.shadowEnabled(),false)
  assert.equal(await manager.getLightProbe(a.id),null)
  finishReflection({texture:new DataTexture(new Uint16Array(4),1,1)})
  await frame()
  assert.equal(manager.shadowEnabled(),true)
  assert.equal(probeCalls,1)
  manager.apply(settings,1024,false)
  assert.equal(manager.shadowEnabled(),false)
  assert.equal(cancellations,1)
  assert.equal(manager.shadowSetup(),null)
  manager.apply(settings,1024,true)
  assert.equal(probeCalls,2)
  finishProbe(probe)
  await frame()
  assert.equal(manager.shadowSetup()?.wallShadows,true)
  assert.equal(manager.shadowSetup()?.samples.length,1)
  manager.apply({...settings,projection:'grounded'},1024,true)
  assert.equal(manager.shadowSetup()?.wallShadows,false)
  assert.equal(probeCalls,2,'reuse the cached probe after switching projections')
  manager.apply({...settings,projection:'infinite'},1024,true)
  assert.equal(manager.shadowEnabled(),false)
  assert.equal(manager.shadowSetup(),null)
})
