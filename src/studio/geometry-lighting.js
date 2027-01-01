// Geometry-aware quadrature of the cached HDR probe. Radiance is conserved:
// a finite surface patch changes apparent solid angle, not emitted radiance.
import {Vector3} from 'three'
import {groundedCaptureOrigin,panoramaSampleMatrix} from './ground-projection.js'
import {roomRay,worldRoom,roomGeometry} from './room-geometry.js'
import {validLightProbe} from './hdr-light-probe.js'

// Stable character-space IBL origin. Scene placement moves the photographed
// geometry, not this anchor; animation and camera orbit do not invalidate it.
export const localLightingAnchor=Object.freeze([0,.95,0])
export function geometryEmitter(direction,settings,room,geometry){
  const d=new Vector3(...direction).normalize(),capture=groundedCaptureOrigin(settings)
  if(settings.projection==='room'&&room){
    const hit=roomRay([0,0,0],d.toArray(),room,settings.cameraHeightMeters,geometry,true)
    // A missing ceiling exposes the distant environment, not an imaginary roof.
    return hit?{position:capture.addScaledVector(d,hit.distance).toArray(),normal:hit.normal}:null
  }
  const radius=settings.radiusMeters??8,height=settings.cameraHeightMeters??1.55
  const floor=d.y<0?-height/d.y:Infinity
  const isFloor=floor<radius
  return {position:capture.addScaledVector(d,isFloor?floor:radius).toArray(),
    normal:isFloor?[0,1,0]:d.clone().negate().toArray()}
}

export function localPatch(direction,emitter,capture,anchor){
  const d=new Vector3(...direction)
  if(!emitter)return {direction:d.toArray(),scale:1}
  const position=new Vector3(...emitter.position),normal=new Vector3(...emitter.normal)
  const original=position.clone().sub(capture),local=position.sub(anchor)
  const distance=local.length()
  if(distance<1e-5)return {direction:d.toArray(),scale:0}
  local.multiplyScalar(1/distance)
  const oldCos=Math.max(.025,-normal.dot(d)),newCos=Math.max(0,-normal.dot(local))
  // Finite cells are not point lights: bound the near-field approximation
  // when the character is nearly touching or outside the calibrated surface.
  const scale=Math.min(16,original.lengthSq()/Math.max(.0025,distance*distance)*newCos/oldCos)
  return {direction:local.toArray(),scale}
}

export function geometryLightSamples(probe,count,settings,room=settings.projection==='room'?worldRoom(settings):null,
  geometry=room?roomGeometry(room):undefined,anchor=new Vector3(...localLightingAnchor)){
  if(!validLightProbe(probe)||![4,8,16,64].includes(count))return {samples:[],ambient:1}
  const rotation=panoramaSampleMatrix(settings).transpose(),capture=groundedCaptureOrigin(settings)
  const feet=new Vector3(anchor.x,(settings.groundOffsetMeters??0)+.01,anchor.z)
  let total=0,groundTotal=0
  const contributions=[]
  for(const [index,group] of [probe.ambient,...probe.regions].entries()){
    let energy=0,ground=0,spreadMoment=new Vector3(),original=new Vector3()
    for(const [e,x,y,z] of group){
      const moment=new Vector3(x,y,z).applyMatrix3(rotation),length=moment.length()
      if(length<1e-10){energy+=e;ground+=e*.25;continue}
      const direction=moment.clone().multiplyScalar(1/length)
      const emitter=geometryEmitter(direction.toArray(),settings,room,geometry)
      const local=localPatch(direction.toArray(),emitter,capture,anchor)
      // Concave rooms can hide a photographed patch behind an intervening wall.
      if(room&&emitter){
        const hit=roomRay(anchor.clone().sub(capture).toArray(),local.direction,room,settings.cameraHeightMeters,geometry)
        if(hit&&hit.distance+1e-4<anchor.distanceTo(new Vector3(...emitter.position)))continue
      }
      const w=e*local.scale
      energy+=w
      const atFeet=localPatch(direction.toArray(),emitter,capture,feet)
      ground+=e*atFeet.scale*Math.max(0,atFeet.direction[1])*length/e
      original.addScaledVector(direction,w);spreadMoment.addScaledVector(direction,w*length/e)
    }
    total+=energy;groundTotal+=ground
    if(index&&energy>0&&original.lengthSq()>1e-12){
      const direction=original.normalize().toArray()
      const emitter=geometryEmitter(direction,settings,room,geometry)
      const local=localPatch(direction,emitter,capture,anchor)
      contributions.push({direction,localDirection:local.direction,position:emitter?.position??null,
        weight:ground,surfaceWeight:energy,spread:Math.acos(Math.min(1,spreadMoment.length()/energy))})
    }
  }
  if(!total)return {samples:[],ambient:1}
  // Rank by the energy at the character, rather than the old capture point.
  // Ground and wall receivers have independent irradiance weights.
  const samples=contributions.sort((a,b)=>b.surfaceWeight-a.surfaceWeight).slice(0,count)
    .map(s=>({...s,weight:groundTotal?s.weight/groundTotal:0,surfaceWeight:s.surfaceWeight/total}))
  return {samples,ambient:Math.max(0,1-samples.reduce((sum,s)=>sum+s.surfaceWeight,0))}
}

export function localEnvironmentKey(source,width,s){
  return JSON.stringify([source,width,s.projection,s.rotation,s.pitch,s.roll,s.cameraHeightMeters,
    s.radiusMeters,s.groundOffsetMeters,s.placementXMeters,s.placementYMeters,s.room])
}
