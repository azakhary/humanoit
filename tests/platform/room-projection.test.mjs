import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,DataTexture,FloatType,RGBAFormat,Scene} from 'three'
import {defaultRoom,checkedRoom,roomRay,editRoomTopology,insideRoomPolygon,worldRoom,setRoomWallVertical,moveRoomCorner,roomCornerLocked,roomCornerHeight,roomMinimumHeight,setRoomFlatCeiling,setRoomCornerHeight,triangulateRoomCeiling,roomCornerPlanes,editRoomPerimeter,roomWallTop,roomWallTriangles,roomGeometry,toggleRoomRidge,constrainRoomPoint} from '../../src/studio/room-geometry.js'
import {roomPointPhoto,photoRoomPoint,calibrateRoomVerticals,relevelRoom,roomPhotoPixels,hitRoomPerimeter,roomWallAtPhoto,dragRoomCornerPhoto,rayPhoto} from '../../src/studio/room-photo.js'
import {groundedCaptureOrigin,groundedLightPosition,groundedProjection,projectGroundRay,panoramaSampleMatrix} from '../../src/studio/ground-projection.js'
import {groundLightSamples} from '../../src/studio/hdr-light-probe.js'
import {checkedBackground,checkedCalibration} from '../../src/studio/background-settings.js'
import {embedHdrScene,readEmbeddedHdrScene,hdrPixelDigest,verifiedEmbeddedLightProbe} from '../../src/studio/hdr-scene-metadata.js'
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
const vec=(a,b,tol=1e-8)=>a.forEach((v,i)=>near(v,b[i],tol))
const settings={projection:'room',room:defaultRoom(),cameraHeightMeters:1.55,groundOffsetMeters:0,radiusMeters:8,brightness:100,rotation:27,pitch:0,roll:0}
test('room ray intersects bounded floor, walls, optional ceiling and open sky',()=>{
  const {room,cameraHeightMeters:h}=settings
  assert.deepEqual(roomRay([0,0,0],[1,0,0],room,h),{surface:'wall',point:[3,0,0],distance:3,wallIndex:1})
  assert.deepEqual(roomRay([0,0,0],[0,-1,0],room,h),{surface:'floor',point:[0,-h,0],distance:h})
  assert.equal(roomRay([0,0,0],[0,1,0],room,h),null)
  const closed={...room,ceilingEnabled:true}
  assert.equal(roomRay([0,0,0],[0,1,0],closed,h).surface,'ceiling')
  const slant={...closed,ceiling:closed.ceiling.map(p=>p.map(v=>v*.5))}
  near(roomRay([0,0,0],[1,0,0],slant,h).point[0],3-1.5*h/3.5)
  const concave=[[-3,-3],[3,-3],[3,3],[1,3],[1,1],[-3,1]],notch={...room,floor:concave,ceiling:concave}
  checkedRoom(notch,h)
  assert.equal(insideRoomPolygon([0,2],concave),false)
  assert.equal(roomRay([0,0,0],[0,0,1],notch,h).distance,1)
  assert.equal(roomRay([0,3,0],[0,1,0],notch,h),null)
})
test('room and dome register with the original camera and diverge after translation',()=>{
  const d=new Vector3(1,-.2,.6).normalize(),capture=groundedCaptureOrigin(settings)
  vec(projectGroundRay(capture.toArray(),d.toArray(),settings).toArray(),d.toArray())
  const displaced=capture.clone().add(new Vector3(1,0,0))
  const ray=projectGroundRay(displaced.toArray(),[0,0,1],settings)
  vec(ray.toArray(),new Vector3(1,0,3).normalize().toArray())
  const moved={...settings,placementXMeters:2,placementYMeters:-1,groundOffsetMeters:.5}
  vec(groundedLightPosition([1,0,0],moved).toArray(),[1,2.05,1])
  vec(groundedLightPosition([0,1,0],moved).toArray(),[-2,10.05,1])
})
test('room validates simple concave contours and paired topology with bounded metadata',()=>{
  const room=defaultRoom(),insert=checkedRoom(editRoomTopology(room,0,.3))
  assert.equal(insert.floor.length,5);assert.deepEqual(insert.floor,insert.ceiling)
  assert.deepEqual(checkedRoom(editRoomTopology(insert,1)),room)
  assert.throws(()=>checkedRoom({...room,floor:[[0,0],[2,2],[2,0],[0,2]]}),/cross|enclose/)
  assert.throws(()=>checkedRoom({...room,floor:room.floor.slice(1)}),/correspond|enclose/)
  assert.throws(()=>checkedRoom({...room,ceilingHeightMeters:1}),/wall height/)
  assert.throws(()=>checkedRoom({...room,floor:Array(33).fill([0,0])}),/3–32/)
  assert.throws(()=>checkedRoom({...room,floor:room.floor.map(p=>[p[0]+10,p[1]])}),/enclose/)
  assert.throws(()=>checkedRoom({...room,floor:room.floor.map(p=>[Infinity,p[1]])}),/3–32/)
})
test('vertical wall lock projects to the plane, not to the floor vertices',()=>{
  const base={...defaultRoom(),ceilingEnabled:true}
  base.ceiling=base.ceiling.map(([x,z])=>[x*.8,z*.7])
  const original=JSON.stringify(base)
  let locked=checkedRoom(setRoomWallVertical(base,1,true))
  assert.deepEqual(locked.verticalWalls,[false,true,false,false])
  assert.deepEqual(locked.floor,base.floor)
  assert.deepEqual(locked.ceiling,[base.ceiling[0],[3,base.ceiling[1][1]],[3,base.ceiling[2][1]],base.ceiling[3]])
  assert.equal(JSON.stringify(base),original)
  for(const y of [-1,0,1.5])near(roomRay([0,y,0],[1,0,0],locked,1.55).distance,3)
  // Dragging one top junction along a vertical wall preserves the floor,
  // including when adjacent (unlocked) walls lean.
  const view={...settings,room:locked}
  const target=[3,-3.6]
  locked=checkedRoom(dragRoomCornerPhoto(view,'ceiling',1,roomPointPhoto(target,3-settings.cameraHeightMeters,view)))
  vec(locked.ceiling[1],target);assert.deepEqual(locked.floor,base.floor)
  assert.equal(locked.ceilingHeightMeters,3)
  const moved=checkedRoom(moveRoomCorner(locked,'floor',1,[4,-3]))
  for(const i of [1,2])vec(moved.ceiling[i],constrainRoomPoint(moved.ceiling[i],roomCornerPlanes(moved,i)))
  assert.throws(()=>checkedRoom({...locked,verticalWalls:[false,true]}),/constraints/)
  assert.throws(()=>checkedRoom({...locked,verticalWalls:[false,1,false,false]}),/constraints/)
  assert.throws(()=>checkedRoom({...locked,ceiling:base.ceiling}),/align/)
  const adjacent=setRoomWallVertical(locked,2,true)
  assert.equal(roomCornerPlanes(adjacent,2).length,2)
  vec(adjacent.ceiling[2],adjacent.floor[2])
  const released=checkedRoom(setRoomWallVertical(adjacent,1,false))
  assert.equal(roomCornerLocked(released,1),false)
  assert.equal(roomCornerLocked(released,2),true)
})
test('locked ceiling drag changes shared height without moving either outline',()=>{
  const room=setRoomWallVertical({...defaultRoom(),ceilingEnabled:true,rotationAnchor:27},1,true)
  room.ceiling[0]=[-2,-2]
  for(const [pitch,roll,rotation] of [[0,0,27],[13,-18,110],[-9,7,-160]]){
    let view={...settings,room,pitch,roll,rotation}
    const original=JSON.stringify(view)
    for(const height of [3,3.85,2.1,4.42]){
      // Both ends of the locked wall drive the same global height.
      for(const index of [1,2]){
        const uv=roomPointPhoto(room.floor[index],height-view.cameraHeightMeters,view)
        const changed=checkedRoom(dragRoomCornerPhoto(view,'ceiling',index,uv))
        assert.equal(changed.ceilingHeightMeters,height)
        assert.deepEqual(changed.floor,room.floor)
        assert.deepEqual(changed.ceiling,room.ceiling)
        assert.deepEqual(changed.verticalWalls,room.verticalWalls)
        vec(roomPointPhoto(changed.ceiling[index],height-view.cameraHeightMeters,{...view,room:changed}),uv)
      }
    }
    assert.equal(JSON.stringify(view),original)
    const index=1,point=[4,-2.5]
    const moved=checkedRoom(dragRoomCornerPhoto(view,'floor',index,roomPointPhoto(point,-view.cameraHeightMeters,view)))
    vec(moved.floor[index],point);vec(moved.ceiling[index],constrainRoomPoint(moved.ceiling[index],roomCornerPlanes(moved,index)))
    assert.equal(moved.ceilingHeightMeters,room.ceilingHeightMeters)
    const independent=checkedRoom(dragRoomCornerPhoto(view,'ceiling',0,roomPointPhoto([-2.5,-2.5],room.ceilingHeightMeters-view.cameraHeightMeters,view)))
    vec(independent.ceiling[0],[-2.5,-2.5])
    assert.deepEqual(independent.floor,room.floor)
    assert.equal(independent.ceilingHeightMeters,room.ceilingHeightMeters)
  }
})
test('vertical height drag tolerates seam and off-axis pointer movement and clamps to valid height',()=>{
  const room=setRoomWallVertical({...defaultRoom(),ceilingEnabled:true,rotationAnchor:0},3,true)
  // Insert a locked corner exactly on the panorama seam.
  const split=checkedRoom(editRoomTopology(room,3,.5))
  const view={...settings,room:split,rotation:93}
  const index=4,[x,z]=split.floor[index]
  assert.deepEqual([x,z],[-3,0])
  const uv=roomPointPhoto([x,z],3-view.cameraHeightMeters,view)
  near(uv[0],0)
  for(const u of [0,1,-1]){
    const changed=dragRoomCornerPhoto(view,'ceiling',index,[u,uv[1]],true)
    assert.equal(changed.ceilingHeightMeters,3)
    assert.deepEqual(changed.floor,split.floor)
  }
  // Projection into the vertical plane discards perpendicular ray motion.
  const offAxis=rayPhoto(new Vector3(x,3-view.cameraHeightMeters,.4))
  assert.equal(dragRoomCornerPhoto(view,'ceiling',index,offAxis,true).ceilingHeightMeters,3)
  const low=dragRoomCornerPhoto(view,'ceiling',index,roomPointPhoto([x,z],-1,view),true)
  near(low.ceilingHeightMeters,view.cameraHeightMeters+.05)
  const high=dragRoomCornerPhoto(view,'ceiling',index,roomPointPhoto([x,z],100,view),true)
  assert.equal(high.ceilingHeightMeters,30)
  checkedRoom(low);checkedRoom(high)
  assert.throws(()=>dragRoomCornerPhoto(view,'ceiling',index,[.5,.4],true),/vertical wall edge/)
})
test('variable ceiling mode keeps floor level and changes only the selected corner height',()=>{
  const legacy=setRoomWallVertical({...defaultRoom(),ceilingEnabled:true},1,true)
  assert.equal(checkedRoom(legacy).ceilingHeightsMeters,undefined)
  const room=checkedRoom(setRoomFlatCeiling(legacy,false))
  assert.deepEqual(room.ceilingHeightsMeters,[3.5,3.5,3.5,3.5])
  const initial={...settings,room,rotation:93,pitch:13,roll:-12}
  const uv=roomPointPhoto(room.ceiling[1],3-settings.cameraHeightMeters,initial)
  const moved=checkedRoom(dragRoomCornerPhoto(initial,'ceiling',1,uv))
  assert.deepEqual(moved.ceilingHeightsMeters,[3.5,3,3.5,3.5])
  assert.deepEqual(moved.floor,room.floor)
  assert.deepEqual(moved.ceiling,room.ceiling)
  const next={...initial,room:moved}
  const raw=roomPointPhoto(moved.ceiling[2],4.2-settings.cameraHeightMeters,next)
  const changed=checkedRoom(dragRoomCornerPhoto(next,'ceiling',2,raw))
  assert.deepEqual(changed.ceilingHeightsMeters,[3.5,3,4.2,3.5])
  assert.deepEqual(changed.verticalWalls,room.verticalWalls)
  assert.equal(roomMinimumHeight(changed),3)
  // Shift-drag an unlocked ceiling corner vertically, or drag normally at its own height.
  const view={...initial,room:changed}
  const taller=checkedRoom(dragRoomCornerPhoto(view,'ceiling',0,roomPointPhoto(room.ceiling[0],4-settings.cameraHeightMeters,view),true))
  assert.equal(roomCornerHeight(taller,0),4)
  assert.deepEqual(taller.ceiling,room.ceiling)
  const altered={...view,room:taller}
  const lean=checkedRoom(dragRoomCornerPhoto(altered,'ceiling',0,roomPointPhoto([-2,-2],4-settings.cameraHeightMeters,altered)))
  vec(lean.ceiling[0],[-2,-2]);assert.deepEqual(lean.ceilingHeightsMeters,taller.ceilingHeightsMeters)
  const numeric=checkedRoom(setRoomCornerHeight(lean,0,2.9))
  assert.deepEqual(numeric.ceilingHeightsMeters,[2.9,3,4.2,3.5])
  const flat=checkedRoom(setRoomFlatCeiling(numeric,true))
  assert.equal(flat.ceilingHeightsMeters,undefined)
  assert.equal(flat.ceilingHeightMeters,3.4)
  assert.deepEqual(flat.floor,room.floor)
  assert.throws(()=>checkedRoom({...numeric,ceilingHeightsMeters:[3,4]}),/corner height/)
  assert.throws(()=>checkedRoom({...numeric,ceilingHeightsMeters:[3,4,2,31]}),/corner height/)
  assert.throws(()=>checkedRoom(numeric,2.9),/corner height/)
  assert.throws(()=>checkedRoom({...numeric,ceilingHeightsMeters:[3,4,NaN,3]}),/corner height/)
})
test('triangulated ceiling intersects a sloped plane and preserves trapezoid wall geometry',()=>{
  const room=checkedRoom({...defaultRoom(),ceilingEnabled:true,verticalWalls:[true,true,true,true],ceilingHeightsMeters:[2.5,4,4,2.5]})
  const h=1.55
  for(const x of [-2,0,2])for(const z of [-2,0,2]){
    const hit=roomRay([x,0,z],[0,1,0],room,h)
    assert.equal(hit.surface,'ceiling');near(hit.point[1],3.25+.25*x-h)
    assert.equal(roomRay([x,0,z],[0,-1,0],room,h).surface,'floor')
    assert.equal(roomRay([x,6,z],[0,-1,0],room,h).surface,'ceiling')
  }
  const side=roomRay([0,1,0],[1,0,0],room,h)
  assert.equal(side.wallIndex,1);near(side.point[0],3)
  assert.equal(roomRay([0,0,0],[0,1,0],{...room,ceilingEnabled:false},h),null)
  const s={...settings,room,rotation:0}
  vec(groundedLightPosition([0,1,0],s).toArray(),[0,3.25,0])
  const translated=projectGroundRay([2,h,0],[0,1,0],s)
  vec(translated.toArray(),new Vector3(2,3.75-h,0).normalize().toArray())
})
test('roof triangulation preserves concave contours and collinear vertices with independent height',()=>{
  const points=[[-3,-3],[0,-3],[3,-3],[3,3],[1,3],[1,1],[-3,1]]
  for(const contour of [points,[...points].reverse()]){
    const roof=triangulateRoomCeiling(contour)
    assert.equal(roof.length,contour.length-2)
    assert.equal(new Set(roof.flat()).size,contour.length)
    const area=ps=>Math.abs(ps.reduce((s,p,i)=>s+p[0]*ps[(i+1)%ps.length][1]-p[1]*ps[(i+1)%ps.length][0],0)/2)
    near(roof.reduce((s,ids)=>s+area(ids.map(i=>contour[i])),0),area(contour))
    const room=checkedRoom({...defaultRoom(),floor:contour,ceiling:contour,ceilingEnabled:true,
      ceilingHeightsMeters:contour.map(([x,z])=>x===0&&z===-3?4.5:3)})
    const top=roomRay([0,0,-2.999],[0,1,0],room,1.55)
    assert.equal(top.surface,'ceiling');near(top.point[1],4.5-1.55,.002)
    assert.equal(roomRay([0,0,2],[0,1,0],room,1.55),null)
  }
})
test('variable ceiling heights follow topology, yaw and tilt',()=>{
  const room=checkedRoom({...defaultRoom(),ceilingEnabled:true,rotationAnchor:27,verticalWalls:[true,true,true,true],ceilingHeightsMeters:[2.5,3,4,3.5]})
  const split=checkedRoom(editRoomTopology(room,3,.5))
  assert.deepEqual(split.ceilingHeightsMeters,[2.5,3,4,3.5,3])
  assert.deepEqual(checkedRoom(editRoomTopology(split,4)),room)
  const initial={...settings,room,rotation:100}
  const next={...initial,...relevelRoom(initial,4,-3)}
  next.room.ceiling.forEach((p,i)=>{
    vec(p,next.room.floor[i])
    assert.ok(roomCornerHeight(next.room,i)>next.cameraHeightMeters)
    vec(roomPointPhoto(room.floor[i],-1.55,initial),roomPointPhoto(next.room.floor[i],-1.55,next))
  })
  const turned=worldRoom({...next,rotation:-91})
  assert.deepEqual(turned.ceilingHeightsMeters,next.room.ceilingHeightsMeters)
  turned.floor.forEach((p,i)=>vec(p,turned.ceiling[i]))
})
function gableRoom(){
  let room=checkedRoom({...defaultRoom(),ceilingEnabled:true,verticalWalls:[true,true,true,true],ceilingHeightsMeters:[3,3,3,3]})
  room=checkedRoom(editRoomPerimeter(room,'ceiling',0,.5))
  room=checkedRoom(editRoomPerimeter(room,'ceiling',3,.5))
  room=checkedRoom(setRoomCornerHeight(room,1,4.5))
  room=checkedRoom(setRoomCornerHeight(room,4,4.5))
  return checkedRoom(toggleRoomRidge(room,1,4))
}
test('independent ceiling nodes and a ridge form two vaulted roof planes',()=>{
  const room=gableRoom(),h=1.55
  assert.equal(room.floor.length,4);assert.equal(room.ceiling.length,6)
  assert.deepEqual(room.ceilingRidges,[[1,4]])
  assert.deepEqual(room.ceiling[1],[0,-3]);assert.deepEqual(room.ceiling[4],[0,3])
  const geometry=roomGeometry(room)
  assert.equal(geometry.walls.length,10);assert.equal(geometry.roof.length,4)
  for(const x of [-2.5,0,2.5])for(const z of [-2,0,2]){
    const hit=roomRay([x,0,z],[0,1,0],room,h,geometry)
    assert.equal(hit.surface,'ceiling');near(hit.point[1],4.5-.5*Math.abs(x)-h)
  }
  // A ray toward the gable above the eaves hits the actual wall, not a hole.
  const wall=roomRay([0,2.6,0],[0,0,-1],room,h,geometry)
  assert.equal(wall.wallIndex,0);near(wall.point[2],-3)
  const view={...settings,room,pitch:10,roll:-6,rotation:95}
  const target=[.4,-3]
  const moved=checkedRoom(dragRoomCornerPhoto(view,'ceiling',1,roomPointPhoto(target,4.2-h,view)))
  vec(moved.ceiling[1],target);assert.deepEqual(moved.floor,room.floor)
  near(moved.ceilingHeightsMeters[1],4.2)
  assert.deepEqual(moved.ceilingRidges,room.ceilingRidges)
  assert.throws(()=>checkedRoom(toggleRoomRidge(room,0,3)),/cross|inside/)
})
test('independent gable stays registered through camera tilt and yaw',()=>{
  const room={...gableRoom(),rotationAnchor:27}
  const initial={...settings,room,rotation:127}
  const next={...initial,...relevelRoom(initial,3,-2)}
  assert.deepEqual(next.room.ceilingRidges,room.ceilingRidges)
  assert.deepEqual(next.room.floorParams,room.floorParams)
  assert.deepEqual(next.room.ceilingParams,room.ceilingParams)
  for(let i=0;i<room.floor.length;i++)vec(roomPointPhoto(room.floor[i],-1.55,initial),roomPointPhoto(next.room.floor[i],-1.55,next))
  for(const i of [1,4])vec(roomPointPhoto(room.ceiling[i],roomCornerHeight(room,i)-1.55,initial),
    roomPointPhoto(next.room.ceiling[i],roomCornerHeight(next.room,i)-1.55,next))
  const turned=worldRoom({...next,rotation:-91})
  turned.ceiling.forEach((p,i)=>vec(p,constrainRoomPoint(p,roomCornerPlanes(turned,i))))
})
test('floor-only nodes create virtual roof junctions and preserve ridge indices on edits',()=>{
  const room=gableRoom()
  const floor=checkedRoom(editRoomPerimeter(room,'floor',1,.33))
  assert.equal(floor.floor.length,5);assert.deepEqual(floor.ceiling,room.ceiling)
  assert.deepEqual(floor.verticalWalls,[true,true,true,true,true])
  const junction=roomWallTop(floor,1).at(-1)
  vec(junction,roomWallTop(floor,2)[0])
  near(junction[0],3);near(junction[1],-1.02);near(junction[2],3)
  const restored=checkedRoom(editRoomPerimeter(floor,'floor',2))
  assert.deepEqual(restored,room)
  const roof=checkedRoom(editRoomPerimeter(room,'ceiling',5,.4))
  assert.equal(roof.ceiling.length,7);assert.deepEqual(roof.floor,room.floor)
  const deleted=checkedRoom(editRoomPerimeter(roof,'ceiling',6))
  assert.deepEqual(deleted,room)
  const deleteRidgeEndpoint=checkedRoom(editRoomPerimeter(room,'ceiling',1))
  assert.equal(deleteRidgeEndpoint.ceilingRidges,undefined)
  assert.deepEqual(deleteRidgeEndpoint.floor,room.floor)
})
test('maximum independent contour sizes stay within the wall triangle budget',()=>{
  const ring=phase=>Array.from({length:32},(_,i)=>[Math.cos((i+phase)*2*Math.PI/32)*3,Math.sin((i+phase)*2*Math.PI/32)*3])
  const room=checkedRoom({...defaultRoom(),floor:ring(0),ceiling:ring(.5),ceilingEnabled:true,
    floorParams:Array.from({length:32},(_,i)=>i/32),ceilingParams:Array.from({length:32},(_,i)=>(i+.5)/32)})
  assert.equal(roomWallTriangles(room).length,96)
  const scene=new Scene(),projection=groundedProjection(scene),texture=new DataTexture()
  projection.apply(texture,{...settings,room})
  const u=scene.children[0].material.uniforms
  assert.equal(u.roomWallCount.value,96)
  assert.equal(u.roomWallTexture.value.image.data.length,96*3*4)
  projection.dispose();texture.dispose()
})
test('wall constraints follow perimeter insertions and deletions, including seam edge',()=>{
  const base={...defaultRoom(),ceilingEnabled:true}
  base.floor[1]=[2,-3];base.ceiling[1]=[2,-3]
  const room=setRoomWallVertical(base,3,true)
  const split=checkedRoom(editRoomTopology(room,3,.5))
  assert.deepEqual(split.verticalWalls,[false,false,false,true,true])
  assert.deepEqual(checkedRoom(editRoomTopology(split,4)),checkedRoom(room))
  const merged=checkedRoom(editRoomTopology(room,0))
  assert.deepEqual(merged.verticalWalls,[false,false,false])
  const both=setRoomWallVertical(room,0,true)
  assert.deepEqual(checkedRoom(editRoomTopology(both,0)).verticalWalls,[false,false,true])
})
test('wall face picking honours anchored yaw, tilt, seam, floor and ceiling',()=>{
  const room={...defaultRoom(),ceilingEnabled:true,rotationAnchor:0}
  for(const [pitch,roll] of [[0,0],[13,-12]]){
    const view={...settings,room,rotation:93,pitch,roll}
    for(const [i,p] of [[0,[0,-3]],[1,[3,0]],[2,[0,3]],[3,[-3,0]]])
      assert.equal(roomWallAtPhoto(roomPointPhoto(p,0,view),view),i)
    assert.equal(roomWallAtPhoto(roomPointPhoto([0,0],-1.55,view),view),null)
    assert.equal(roomWallAtPhoto(roomPointPhoto([0,0],1.95,view),view),null)
  }
  const view={...settings,room,rotation:0}
  assert.equal(roomWallAtPhoto([0,.5],view),3)
  assert.equal(roomWallAtPhoto([1,.5],view),3)
  assert.equal(roomWallAtPhoto([0,.5],{...view,room:{...room,ceilingEnabled:false}}),null)
})
test('pitch, roll and yaw preserve vertical locks and unlocked photographic corners',()=>{
  const room=setRoomWallVertical({...defaultRoom(),ceilingEnabled:true,rotationAnchor:27},1,true)
  const initial={...settings,room,rotation:100}
  const next={...initial,...relevelRoom(initial,5,-6)}
  assert.deepEqual(next.room.verticalWalls,room.verticalWalls)
  for(let i=0;i<room.floor.length;i++){
    vec(roomPointPhoto(room.floor[i],-1.55,initial),roomPointPhoto(next.room.floor[i],-1.55,next))
    if(roomCornerLocked(room,i))vec(next.room.ceiling[i],constrainRoomPoint(next.room.ceiling[i],roomCornerPlanes(next.room,i)))
    else vec(roomPointPhoto(room.ceiling[i],1.95,initial),roomPointPhoto(next.room.ceiling[i],1.95,next))
  }
  const turned=worldRoom({...next,rotation:-91})
  for(const i of [1,2])vec(turned.ceiling[i],constrainRoomPoint(turned.ceiling[i],roomCornerPlanes(turned,i)))
  const marks=[[3,1],[-1,3]].flatMap(p=>[-1.55,1.95].map(y=>roomPointPhoto(p,y,next)))
  const calibrated=calibrateRoomVerticals(initial,marks)
  near(calibrated.pitch,5);near(calibrated.roll,-6)
  for(const i of [1,2])vec(calibrated.room.ceiling[i],constrainRoomPoint(calibrated.room.ceiling[i],roomCornerPlanes(calibrated.room,i)))
})
test('photo corner mapping handles tilt, yaw and equirectangular seam',()=>{
  const tilted={...settings,rotation:-167,pitch:13,roll:-18}
  for(const p of [[3,-3],[-3,-3],[-3,.01],[-3,-.01]])for(const y of [-1.55,1.95]){
    vec(photoRoomPoint(roomPointPhoto(p,y,tilted),y,tilted),p)
  }
  assert.throws(()=>photoRoomPoint([.5,.1],-1.55,{...settings,rotation:0}),/horizon/)
})
test('background yaw rotates the entire calibrated room without changing photo registration',()=>{
  const room={...defaultRoom(),rotationAnchor:-155,ceilingEnabled:true}
  room.floor[1]=[4,-2];room.ceiling[1]=[3.5,-1.5]
  const initial={...settings,room,rotation:-155,pitch:13,roll:-18}
  const capture=groundedCaptureOrigin(initial),axis=new Vector3(0,1,0)
  const d=new Vector3(.7,.25,-.6).normalize()
  const light=groundedLightPosition(d.toArray(),initial).sub(capture)
  const rawDirection=d.clone().applyMatrix3(panoramaSampleMatrix(initial)).toArray()
  const probe={version:2,regions:[[[1,...rawDirection]]],ambient:[]}
  const originalSample=groundLightSamples(probe,8,panoramaSampleMatrix(initial))[0]
  const shaderScene=new Scene(),projection=groundedProjection(shaderScene),texture=new DataTexture()
  for(const rotation of [-180,-65,0,175,180,-155]){
    const next={...initial,rotation},turned=worldRoom(next),delta=(rotation-initial.rotation)*Math.PI/180
    const worldDirection=d.clone().applyAxisAngle(axis,delta)
    const sample=groundLightSamples(probe,8,panoramaSampleMatrix(next))[0]
    vec(sample.direction,worldDirection.toArray())
    near(sample.weight,originalSample.weight)
    const expectedLight=light.clone().applyAxisAngle(axis,delta)
    vec(groundedLightPosition(worldDirection.toArray(),next).sub(capture).toArray(),expectedLight.toArray())
    vec(new Vector3(0,1,0).applyMatrix3(panoramaSampleMatrix(initial)).toArray(),
      new Vector3(0,1,0).applyMatrix3(panoramaSampleMatrix(next)).toArray())
    for(const key of ['floor','ceiling']){
      const y=key==='floor'?-initial.cameraHeightMeters:room.ceilingHeightMeters-initial.cameraHeightMeters
      room[key].forEach((p,i)=>{
        const a=new Vector3(p[0],y,p[1]).applyMatrix3(panoramaSampleMatrix(initial))
        const q=turned[key][i],b=new Vector3(q[0],y,q[1]).applyMatrix3(panoramaSampleMatrix(next))
        vec(a.toArray(),b.toArray())
        vec(roomPointPhoto(p,y,initial),roomPointPhoto(p,y,next))
        vec(photoRoomPoint(roomPointPhoto(p,y,next),y,next),p)
      })
    }
    const origin=capture.clone().add(new Vector3(.3,.1,.4)),turnedOrigin=origin.clone().sub(capture).applyAxisAngle(axis,delta).add(capture)
    vec(projectGroundRay(turnedOrigin.toArray(),worldDirection.toArray(),next).toArray(),
      projectGroundRay(origin.toArray(),d.toArray(),initial).applyAxisAngle(axis,delta).toArray())
    projection.apply(texture,next)
    const uniforms=shaderScene.children[0].material.uniforms
    vec(uniforms.roomFloor.value[1].toArray(),turned.floor[1])
    vec(uniforms.roomCeiling.value[1].toArray(),[turned.ceiling[1][0],room.ceilingHeightMeters,turned.ceiling[1][1]])
    assert.deepEqual(next.room,room) // no destructive edits or accumulated rounding
  }
  projection.dispose();texture.dispose()
  assert.throws(()=>checkedRoom({...room,rotationAnchor:181}),/rotation anchor/)
})
test('anchored yaw maintains the correct sample matrix even near Euler singularities',()=>{
  const axis=new Vector3(0,1,0)
  for(const pitch of [-90,-89.9999,0,89.9999,90])for(const roll of [-80,0,53])for(const rotation of [-180,33,90,180]){
    const base={...settings,pitch,roll,rotation:33,room:{...settings.room,rotationAnchor:33}}
    const next={...base,rotation},delta=(rotation-base.rotation)*Math.PI/180
    for(const e of [[1,0,0],[0,1,0],[0,0,1]]){
      const a=new Vector3(...e).applyMatrix3(panoramaSampleMatrix(base))
      const b=new Vector3(...e).applyAxisAngle(axis,delta).applyMatrix3(panoramaSampleMatrix(next))
      vec(a.toArray(),b.toArray())
    }
  }
})
test('direct perimeter picking targets either contour, including the panorama seam',()=>{
  const nodes=[{key:'floor',index:0,p:[20,70]},{key:'ceiling',index:0,p:[20,30]},
    {key:'ceiling',index:2,p:[99,30]}]
  const segments=[
    {key:'floor',index:0,p:[20,70],q:[60,70],t0:0,t1:1},
    {key:'ceiling',index:0,p:[20,30],q:[60,30],t0:0,t1:1},
    {key:'ceiling',index:2,p:[-1,30],q:[8,34],t0:.4,t1:.6}
  ]
  const pick=(p,active='floor')=>hitRoomPerimeter(p,nodes,segments,100,5,active)
  assert.deepEqual(pick([40,30]),{key:'ceiling',index:0,kind:'edge',t:.5})
  assert.deepEqual(pick([50,71],'ceiling'),{key:'floor',index:0,kind:'edge',t:.75})
  assert.deepEqual(pick([23,30]),{key:'ceiling',index:0,kind:'node'})
  assert.deepEqual(pick([1,30]),{key:'ceiling',index:2,kind:'node'})
  assert.equal(pick([6,33]).key,'ceiling')
  assert.equal(pick([40,50]),null)
  assert.equal(hitRoomPerimeter([20,30],nodes.slice(0,1),segments.slice(0,1),100,5,'floor'),null)
  const coincident=[{key:'floor',index:0,p:[20,30]},nodes[1]]
  assert.equal(hitRoomPerimeter([20,30],coincident,[],100,5,'ceiling').key,'ceiling')
})
test('manual pitch and roll keep photographed corners registered after yaw rotation',()=>{
  const room={...defaultRoom(),rotationAnchor:27,ceilingEnabled:true}
  room.floor[1]=[4,-2];room.ceiling[1]=[3.5,-1.5]
  const initial={...settings,room,rotation:112,pitch:2,roll:-3}
  const original=JSON.stringify(initial)
  let next=initial
  const axes=['floor','ceiling']
  for(let cycle=0;cycle<20;cycle++)for(const [pitch,roll] of [[6,-3],[6,4],[2,4],[2,-3]]){
    next={...next,...relevelRoom(next,pitch,roll)}
    assert.equal(next.room.rotationAnchor,27)
    for(const key of axes){
      const y=key==='floor'?-initial.cameraHeightMeters:room.ceilingHeightMeters-initial.cameraHeightMeters
      const originalWorld=worldRoom(initial)[key],newWorld=worldRoom(next)[key]
      room[key].forEach((p,i)=>{
        vec(roomPointPhoto(p,y,initial),roomPointPhoto(next.room[key][i],y,next))
        const a=new Vector3(originalWorld[i][0],y,originalWorld[i][1]).applyMatrix3(panoramaSampleMatrix(initial)).normalize()
        const b=new Vector3(newWorld[i][0],y,newWorld[i][1]).applyMatrix3(panoramaSampleMatrix(next)).normalize()
        vec(a.toArray(),b.toArray())
      })
    }
  }
  assert.equal(JSON.stringify(initial),original)
  for(const key of axes)room[key].forEach((p,i)=>vec(next.room[key][i],p))
  assert.equal(relevelRoom(next,next.pitch,next.roll).room,next.room)
  assert.throws(()=>relevelRoom(initial,90,0),/horizon|perimeter|room/i)
  assert.throws(()=>relevelRoom(initial,NaN,0),/tilt/)
  assert.equal(JSON.stringify(initial),original)
})
test('level adjustment keeps open rooms vertical and preserves dormant custom ceilings',()=>{
  const open={...settings,room:{...defaultRoom(),rotationAnchor:settings.rotation}}
  const turned=relevelRoom(open,4,3)
  assert.equal(turned.room.ceilingEnabled,false)
  assert.deepEqual(turned.room.floor,turned.room.ceiling)
  const custom={...open,room:{...open.room,ceiling:open.room.ceiling.map(([x,z])=>[x*.8,z*.8])}}
  const next={...custom,...relevelRoom(custom,4,3)}
  const y=custom.room.ceilingHeightMeters-custom.cameraHeightMeters
  custom.room.ceiling.forEach((p,i)=>vec(roomPointPhoto(p,y,custom),roomPointPhoto(next.room.ceiling[i],y,next)))
  assert.equal(next.room.ceilingEnabled,false)
})
test('two marked verticals recover pitch and roll without moving photo anchors',()=>{
  const actual={...settings,pitch:12,roll:-7,rotation:35}
  const initial={...actual,rotation:110,pitch:0,roll:0,room:{...defaultRoom(),rotationAnchor:35,ceilingEnabled:true}}
  const marks=[[3,1],[-1,3]].flatMap(p=>[-1.55,1.95].map(y=>roomPointPhoto(p,y,actual)))
  const correction=calibrateRoomVerticals(initial,marks)
  near(correction.pitch,12);near(correction.roll,-7)
  const updated={...initial,...correction}
  for(const key of ['floor','ceiling']){
    const y=key==='floor'?-1.55:1.95
    initial.room[key].forEach((p,i)=>vec(roomPointPhoto(p,y,initial),roomPointPhoto(updated.room[key][i],y,updated)))
  }
  assert.throws(()=>calibrateRoomVerticals(initial,[marks[0],marks[1],marks[0],marks[1]]),/different viewing directions/)
})
test('preview uses the same north/south orientation as the texture upload',()=>{
  const texture=new DataTexture(new Float32Array([2,0,0,1,2,0,0,1,0,0,2,1,0,0,2,1]),2,2,RGBAFormat,FloatType)
  texture.flipY=true
  assert.ok(roomPhotoPixels(texture).pixels[0]>180)
  texture.flipY=false
  assert.ok(roomPhotoPixels(texture).pixels[2]>180)
  texture.dispose()
})
test('room backdrop uploads paired contours and restores the ordinary dome',()=>{
  const scene=new Scene(),projection=groundedProjection(scene),texture=new DataTexture()
  projection.apply(texture,settings)
  const u=scene.children[0].material.uniforms
  assert.equal(u.roomCount.value,4)
  assert.equal(u.roomCeilingEnabled.value,false)
  const room={...settings.room,ceilingEnabled:true,ceiling:settings.room.ceiling.map(([x,z])=>[x/2,z/2])}
  projection.apply(texture,{...settings,room})
  assert.equal(u.roomCeilingEnabled.value,true)
  vec(u.roomCeiling.value[0].toArray(),[-1.5,3.5,-1.5])
  const roof={...room,ceilingHeightsMeters:[2.5,3,4,3.5]}
  projection.apply(texture,{...settings,room:roof})
  assert.equal(u.roomRoofCount.value,2)
  assert.deepEqual(u.roomCeiling.value.slice(0,4).map(v=>v.y),roof.ceilingHeightsMeters)
  const indices=Array.from(u.roomRoofTriangles.value.slice(0,2),code=>[code&31,(code>>5)&31,(code>>10)&31])
  assert.deepEqual(indices,triangulateRoomCeiling(roof.ceiling))
  projection.apply(texture,{...settings,room:{...roof,ceilingEnabled:false}})
  assert.equal(u.roomRoofCount.value,0)
  assert.deepEqual(u.roomCeiling.value.slice(0,4).map(v=>v.y),Array(4).fill(room.ceilingHeightMeters))
  projection.apply(texture,{...settings,projection:'grounded'})
  assert.equal(u.roomCount.value,0)
  assert.equal(u.roomRoofCount.value,0)
  projection.dispose();texture.dispose()
})
const encoder=new TextEncoder()
const raw=new Uint8Array([...encoder.encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n'),...Array.from({length:8},()=>[128,64,32,129]).flat()])
const asset=raw=>({id:'a'.repeat(64),name:'test.hdr',format:'hdr',size:raw.length,width:4,height:2})
const record=(raw,extra={})=>({version:3,id:asset(raw).id,settings:checkedBackground({id:asset(raw).id,mode:'panorama',...settings,...extra},asset(raw))})
test('HDR room metadata preserves individual vertical wall constraints',async()=>{
  const initial=setRoomWallVertical({...defaultRoom(),ceilingEnabled:true},2,true)
  const view={...settings,room:initial}
  const room=dragRoomCornerPhoto(view,'ceiling',2,roomPointPhoto(initial.floor[2],3-settings.cameraHeightMeters,view))
  assert.equal(room.ceilingHeightMeters,3)
  const r=record(raw,{room})
  const saved=embedHdrScene(raw,asset(raw),r)
  const restored=readEmbeddedHdrScene(saved).settings.room
  assert.deepEqual(restored,r.settings.room)
  assert.deepEqual(restored.verticalWalls,[false,false,true,false])
  assert.equal(await hdrPixelDigest(saved),await hdrPixelDigest(raw))
})
test('HDR room metadata preserves nonflat heights and unchanged panorama pixels',async()=>{
  const r=record(raw,{room:checkedRoom({...defaultRoom(),ceilingEnabled:true,verticalWalls:[true,true,true,true],ceilingHeightsMeters:[3,4,3.5,2.5]})})
  const saved=embedHdrScene(raw,asset(raw),r)
  assert.deepEqual(readEmbeddedHdrScene(saved).settings.room,r.settings.room)
  assert.equal(await hdrPixelDigest(saved),await hdrPixelDigest(raw))
  assert.deepEqual(embedHdrScene(saved,asset(saved),r),saved)
})
test('HDR preserves independent topology, vertical planes and roof ridges',async()=>{
  const r=record(raw,{room:gableRoom()})
  const saved=embedHdrScene(raw,asset(raw),r)
  assert.deepEqual(readEmbeddedHdrScene(saved).settings.room,r.settings.room)
  assert.equal(await hdrPixelDigest(saved),await hdrPixelDigest(raw))
  const scene=new Scene(),projection=groundedProjection(scene),texture=new DataTexture()
  projection.apply(texture,{...settings,room:r.settings.room})
  const u=scene.children[0].material.uniforms
  assert.equal(u.roomCount.value,4);assert.equal(u.roomCeilingCount.value,6)
  assert.equal(u.roomWallCount.value,10);assert.equal(u.roomRoofCount.value,4)
  const expected=roomWallTriangles(r.settings.room).flatMap(t=>t.vertices.flatMap(p=>[...p,1]))
  vec(Array.from(u.roomWallTexture.value.image.data.slice(0,expected.length)),expected,1e-6)
  projection.dispose();texture.dispose()
})
test('portable HDR stores room independently of legacy calibration and preserves pixels and probe',async()=>{
  const a=asset(raw)
  const legacyRoom=checkedBackground({id:a.id,mode:'panorama',...settings},a)
  assert.equal(legacyRoom.room.rotationAnchor,settings.rotation)
  const leveled=relevelRoom({...legacyRoom,rotation:130},12,-5)
  const r=record(raw,{rotation:130,...leveled,hdriShadowQuality:'high',hdriShadowResolution:2048})
  const probe={version:2,regions:[[[1,.6,.8,0]]],ambient:[],pixelDigest:await hdrPixelDigest(raw)}
  const saved=embedHdrScene(raw,a,r,probe)
  const parsed=readEmbeddedHdrScene(saved)
  const {id,...expected}=r.settings
  assert.deepEqual(parsed.settings,expected)
  assert.equal(await hdrPixelDigest(saved),probe.pixelDigest)
  assert.deepEqual(saved.slice(-32),raw.slice(-32))
  assert.deepEqual(await verifiedEmbeddedLightProbe(saved),{version:2,regions:probe.regions,ambient:[]})
  assert.deepEqual(embedHdrScene(saved,asset(saved),r),saved)
  // Stripping only the optional room comments emulates an older reader.
  const text=new TextDecoder().decode(saved.slice(0,-32))
  const without=lines=>new Uint8Array([...encoder.encode(lines),...saved.slice(-32)])
  const legacy=without(text.replace(/^# HUMANOIT_HDR_ROOM_.*\n/gm,''))
  assert.equal(readEmbeddedHdrScene(legacy).settings.projection,'grounded')
  assert.equal(readEmbeddedHdrScene(legacy).settings.room,undefined)
  const bad=without(text.replace(/(# HUMANOIT_HDR_ROOM_DATA )[^\n]+/,'$1!'))
  assert.equal(readEmbeddedHdrScene(bad).settings.projection,'grounded')
  assert.equal(readEmbeddedHdrScene(bad).settings.hdriShadowResolution,2048)
  assert.throws(()=>embedHdrScene(bad,asset(bad),r),/room metadata/)
  const switched=embedHdrScene(saved,asset(saved),{...r,settings:{...r.settings,projection:'infinite'}})
  assert.equal(readEmbeddedHdrScene(switched).settings.projection,'infinite')
  assert.deepEqual(readEmbeddedHdrScene(switched).settings.room,r.settings.room)
  const {room,...noRoom}=r.settings
  const removed=embedHdrScene(saved,asset(saved),{...r,settings:{...noRoom,projection:'grounded'}})
  assert.equal(readEmbeddedHdrScene(removed).settings.room,undefined)
  assert.equal(await hdrPixelDigest(removed),probe.pixelDigest)
  assert.deepEqual(checkedCalibration(r,a),r)
})
