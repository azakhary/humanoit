import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Box3,Scene} from 'three'
import {defaultRoom,roomRay,roomGeometry} from '../../src/studio/room-geometry.js'
import {groundedCaptureOrigin,projectGroundRay} from '../../src/studio/ground-projection.js'
import {geometryEmitter,geometryLightSamples,localPatch,localEnvironmentKey} from '../../src/studio/geometry-lighting.js'
import {surfaceAtlasLayout,surfaceShadowCamera,createHDRISurfaceShadow} from '../../src/studio/hdri-surface-shadow.js'

const settings={projection:'room',room:{...defaultRoom(),ceilingEnabled:true},cameraHeightMeters:1.55,
  groundOffsetMeters:0,radiusMeters:8,rotation:0,pitch:0,roll:0,placementXMeters:0,placementYMeters:0}
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
test('finite patch angular reweighting preserves radiance at the capture and grows nearer a window',()=>{
  const capture=groundedCaptureOrigin(settings),direction=[1,0,0],room=settings.room
  const emitter=geometryEmitter(direction,settings,room,roomGeometry(room))
  assert.deepEqual(emitter.position,[3,1.55,0])
  near(emitter.normal[0],-1)
  near(localPatch(direction,emitter,capture,capture).scale,1)
  near(localPatch(direction,emitter,capture,new Vector3(1.5,1.55,0)).scale,4)
  near(localPatch(direction,emitter,capture,new Vector3(-3,1.55,0)).scale,.25)
  assert.equal(localPatch(direction,emitter,capture,new Vector3(4,1.55,0)).scale,0)
  assert.equal(localPatch(direction,null,capture,new Vector3(1,2,3)).scale,1)
})
test('room and dome share finite geometry including photographed floor and open sky',()=>{
  const room=settings.room,geometry=roomGeometry(room)
  const floor=geometryEmitter([0,-1,0],settings,room,geometry)
  assert.deepEqual(floor.position,[0,0,0]);assert.deepEqual(floor.normal,[0,1,0])
  const closed=geometryEmitter([0,1,0],settings,room,geometry)
  near(closed.position[1],room.ceilingHeightMeters)
  assert.deepEqual(closed.normal,[0,-1,0])
  const open={...room,ceilingEnabled:false}
  assert.equal(geometryEmitter([0,1,0],settings,open,roomGeometry(open)),null)
  const dome={...settings,projection:'grounded'}
  assert.deepEqual(geometryEmitter([0,-1,0],dome).position,[0,0,0])
  near(geometryEmitter([0,1,0],dome).position[1],9.55)
})
test('opposing windows are balanced at capture, shift toward the nearer window and preserve ambient fill',()=>{
  const probe={version:2,ambient:[[.2,0,.15,0]],regions:[[[.4,.4,0,0]],[[.4,-.4,0,0]]]}
  const a=geometryLightSamples(probe,4,settings,undefined,undefined,new Vector3(0,1.55,0))
  near(a.samples[0].surfaceWeight,a.samples[1].surfaceWeight)
  const b=geometryLightSamples(probe,4,settings,undefined,undefined,new Vector3(1.5,1.55,0))
  assert.ok(b.samples[0].direction[0]>.99)
  assert.ok(b.samples[0].surfaceWeight>b.samples[1].surfaceWeight*6)
  near(b.ambient+b.samples.reduce((s,v)=>s+v.surfaceWeight,0),1)
  assert.ok(b.samples.some(s=>s.weight>0),'windows at eye level illuminate feet')
  assert.ok(b.samples.reduce((sum,s)=>sum+s.weight,0)<=1+1e-7)
  const c=geometryLightSamples(probe,4,{...settings,placementXMeters:1.5},undefined,undefined,new Vector3(0,1.55,0))
  near(c.samples[0].surfaceWeight,b.samples[0].surfaceWeight)
})
test('local environment key ignores exposure and shadow quality but tracks all geometry/calibration',()=>{
  const key=s=>localEnvironmentKey('hdr',1024,s)
  assert.equal(key(settings),key({...settings,brightness:50,hdriShadowQuality:'ultra',hdriShadowResolution:2048}))
  for(const update of [{placementXMeters:1},{placementYMeters:1},{groundOffsetMeters:.5},{rotation:4},{pitch:4},{roll:4},
    {radiusMeters:10},{cameraHeightMeters:2},{room:{...settings.room,ceilingEnabled:false}},{projection:'grounded'}]){
    assert.notEqual(key(settings),key({...settings,...update}))
  }
  // Local reflection rays match the capture at the capture position, but
  // shift as the character approaches a finite wall.
  const capture=groundedCaptureOrigin(settings)
  assert.ok(projectGroundRay(capture.toArray(),[0,0,1],settings).distanceTo(new Vector3(0,0,1))<1e-8)
  assert.ok(projectGroundRay([1.5,1.55,0],[0,0,1],settings).x>.4)
})
test('room normals are optional and nonflat roof normals follow the actual triangle',()=>{
  const room={...settings.room,ceilingHeightsMeters:[3,4,4,3]}
  const ray=roomRay([0,0,0],[0,1,0],room,1.55,roomGeometry(room),true)
  assert.equal(ray.surface,'ceiling');assert.ok(ray.normal[1]<-.9);assert.ok(Math.abs(ray.normal[0])>.1)
  assert.equal('normal' in roomRay([0,0,0],[0,1,0],room,1.55),false)
})
test('depth cameras cover caster and distinguish wall behind it from surface in front',()=>{
  const bounds=new Box3(new Vector3(-.4,0,-.25),new Vector3(.4,1.8,.25))
  for(const position of [[3,1.5,0],null]){
    const sample={position,direction:[1,0,0],localDirection:[1,0,0]}
    const camera=surfaceShadowCamera(sample,bounds)
    assert.ok(camera)
    for(const x of [-.4,.4])for(const y of [0,1.8])for(const z of [-.25,.25]){
      const v=new Vector3(x,y,z).project(camera)
      assert.ok(Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1)
    }
    assert.ok(new Vector3(-3,.9,0).project(camera).z>new Vector3(0,.9,0).project(camera).z)
    assert.ok(new Vector3(1,.9,0).project(camera).z<new Vector3(0,.9,0).project(camera).z)
  }
})
test('surface atlas tiles use the selected resolution budget; restore renderer and scene state',()=>{
  for(const count of [1,2,4,8,16,64])for(const size of [256,512,1024,2048]){
    const layout=surfaceAtlasLayout(count,size)
    assert.ok(layout.grid**2>=count&&layout.size<=size&&layout.tile>=32)
  }
  const scene=new Scene(),oldTarget={},viewports=[]
  let current=oldTarget,clears=0,draws=0
  const renderer={getRenderTarget:()=>current,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    setRenderTarget(target){current=target},clear(){clears++},render(source,camera){
      assert.equal(source,scene);assert.ok(camera.isCamera);assert.ok(scene.overrideMaterial.isMeshDepthMaterial)
      viewports.push(current.viewport.toArray());draws++
    },autoClear:true,shadowMap:{enabled:true}}
  const shadows=createHDRISurfaceShadow(renderer)
  const bounds=new Box3(new Vector3(-.4,0,-.25),new Vector3(.4,1.8,.25))
  const samples=[{direction:[1,0,0],position:[3,1.5,0],surfaceWeight:.5,spread:.1},
    {direction:[-1,0,0],position:[-3,1.5,0],surfaceWeight:.3,spread:.2}]
  const result=shadows.refresh(scene,bounds,samples,1024,1,.2)
  assert.equal(result.texture.isDepthTexture,true);assert.equal(result.count,2);assert.equal(result.tile,512)
  assert.deepEqual(viewports,[[0,0,512,512],[512,0,512,512]])
  assert.equal(clears,1);assert.equal(draws,2);assert.equal(current,oldTarget)
  assert.equal(scene.overrideMaterial,null);assert.equal(renderer.autoClear,true);assert.equal(renderer.shadowMap.enabled,true)
  near(result.info.image.data[23],.5);near(result.info.image.data[51],.3)
  shadows.dispose()
})
