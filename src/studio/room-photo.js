// Panorama registration and manual vertical-line calibration. Photo UVs
// are top-left origin; the shader uses bottom-left texture coordinates.
import {Vector3,MathUtils,DataUtils,HalfFloatType} from 'three'
import {panoramaSampleMatrix} from './ground-projection.js'
import {checkedRoom,roomAnchorRotation,roomCornerPlanes,constrainRoomPoint,constrainRoomCeiling,roomRay,moveRoomCorner,roomCornerHeight,setRoomCornerHeight} from './room-geometry.js'
export function photoRay([u,v]){
  const lon=(u-.5)*2*Math.PI,lat=(.5-v)*Math.PI,c=Math.cos(lat)
  return new Vector3(c*Math.cos(lon),Math.sin(lat),c*Math.sin(lon))
}
export function rayPhoto(ray){
  const d=ray.clone().normalize()
  return [((.5+Math.atan2(d.z,d.x)/(2*Math.PI))%1+1)%1,.5-Math.asin(MathUtils.clamp(d.y,-1,1))/Math.PI]
}
// Perimeter editing stays in the anchored room coordinate system, even
// when the room has been turned in the viewport.
const roomSampleMatrix=settings=>panoramaSampleMatrix({...settings,rotation:roomAnchorRotation(settings)})
export function roomPointPhoto(point,y,settings){
  return rayPhoto(new Vector3(point[0],y,point[1]).applyMatrix3(roomSampleMatrix(settings)))
}
export function photoRoomPoint(uv,y,settings){
  const ray=photoRay(uv).applyMatrix3(roomSampleMatrix(settings).transpose())
  const t=y/ray.y
  if(!Number.isFinite(t)||t<=0||Math.abs(ray.y)<1e-5)throw Error('Corner must be on the correct side of the level horizon.')
  return [ray.x*t,ray.z*t]
}
// A single locked wall constrains its *plane*, not the X/Z coordinates
// of a corner. Two intersecting planes constrain a vertical line.
// Shift-drag optionally retains X/Z to provide an explicit height edit.
function planeRay(ray,plane){
  const dot=ray.x*plane.normal[0]+ray.z*plane.normal[1],t=plane.offset/dot
  if(!Number.isFinite(t)||t<=0||Math.abs(dot)<1e-6)throw Error('The pointer ray does not intersect the selected wall plane.')
  return [ray.x*t,ray.y*t,ray.z*t]
}
function lineHeight(ray,point){
  const [x,z]=point,distance=Math.hypot(x,z),forward=(ray.x*x+ray.z*z)/distance
  if(!Number.isFinite(forward)||distance<1e-6||(forward<=1e-6&&Math.abs(ray.y)<.999999))
    throw Error('Drag along the selected vertical wall edge.')
  return distance*ray.y/Math.max(forward,1e-6)
}
export function dragRoomCornerPhoto(settings,key,index,uv,heightOnly=false){
  const {room,cameraHeightMeters:cameraHeight}=settings
  if(key==='ceiling'&&room.ceilingEnabled){
    const planes=roomCornerPlanes(room,index)
    if(planes.length||heightOnly){
      const ray=photoRay(uv).applyMatrix3(roomSampleMatrix(settings).transpose())
      const freeOnPlane=planes.length===1&&!heightOnly
      const hit=freeOnPlane?planeRay(ray,planes[0]):null
      const y=hit?hit[1]:lineHeight(ray,room.ceiling[index])
      const h=MathUtils.clamp(Math.round((cameraHeight+y)*100)/100,Math.max(1,cameraHeight+.05),30)
      const changed=hit&&Math.hypot(hit[0]-room.ceiling[index][0],hit[2]-room.ceiling[index][1])>1e-9?moveRoomCorner(room,key,index,[hit[0],hit[2]]):room
      return setRoomCornerHeight(changed,index,h)
    }
  }
  const y=key==='floor'?-cameraHeight:roomCornerHeight(room,index)-cameraHeight
  return moveRoomCorner(room,key,index,photoRoomPoint(uv,y,settings))
}
// Pick the actual nearest room surface using the same anchored panorama
// transform as the perimeter handles and the same wall triangles as rendering.
export function roomWallAtPhoto(uv,settings){
  if(!settings.room.ceilingEnabled)return null
  const d=photoRay(uv).applyMatrix3(roomSampleMatrix(settings).transpose())
  const hit=roomRay([0,0,0],d.toArray(),settings.room,settings.cameraHeightMeters)
  return hit?.surface==='wall'?hit.wallIndex:null
}
// Preserve the photographed corner directions while changing camera tilt.
// The floor and ceiling remain horizontal world planes, not a tilted mesh.
// Work directly with rays (no equirectangular seam or angle round-trip).
export function relevelRoom(settings,pitch,roll){
  if(!Number.isFinite(pitch)||!Number.isFinite(roll)||Math.abs(pitch)>90||Math.abs(roll)>90)
    throw Error('Invalid camera tilt.')
  const room=settings.room
  if(pitch===(settings.pitch??0)&&roll===(settings.roll??0))return {pitch,roll,room}
  const next={...settings,pitch,roll}
  const transform=roomSampleMatrix(next).transpose().multiply(roomSampleMatrix(settings))
  const reproject=([x,z],y)=>{
    const ray=new Vector3(x,y,z).applyMatrix3(transform)
    const t=y/ray.y
    if(!Number.isFinite(t)||t<=0||Math.abs(ray.y/ray.length())<1e-5)
      throw Error('This tilt moves a room corner past the level horizon.')
    return [ray.x*t,ray.z*t]
  }
  const floor=room.floor.map(p=>reproject(p,-settings.cameraHeightMeters))
  const changed={...room,floor}
  const mirrored=!room.ceilingEnabled&&!room.floorParams&&room.floor.length===room.ceiling.length&&room.ceiling.every((p,i)=>p[0]===room.floor[i][0]&&p[1]===room.floor[i][1])
  const heights=room.ceilingHeightsMeters?[...room.ceilingHeightsMeters]:null
  const ceiling=room.ceiling.map((p,i)=>{
    if(mirrored)return [...floor[i]]
    const h=roomCornerHeight(room,i),y=h-settings.cameraHeightMeters,planes=roomCornerPlanes(changed,i)
    if(!planes.length)return reproject(p,y)
    const ray=new Vector3(p[0],y,p[1]).applyMatrix3(transform)
    let point
    if(planes.length===1&&heights){
      const hit=planeRay(ray,planes[0]);point=[hit[0],hit[2]];heights[i]=settings.cameraHeightMeters+hit[1]
    }else{
      point=constrainRoomPoint(reproject(p,y),planes)
      if(heights)heights[i]=settings.cameraHeightMeters+lineHeight(ray.normalize(),point)
    }
    return point
  })
  const updated=constrainRoomCeiling({...room,floor,ceiling,...(heights?{ceilingHeightsMeters:heights}:{})})
  return {pitch,roll,room:checkedRoom(updated,settings.cameraHeightMeters)}
}
export function calibrateRoomVerticals(settings,uvs){
  if(uvs.length!==4)throw Error('Mark two different vertical wall edges.')
  const r=uvs.map(photoRay),n=r[0].clone().cross(r[1]),m=r[2].clone().cross(r[3])
  if(n.length()<.01||m.length()<.01)throw Error('Choose longer vertical edges.')
  const up=n.normalize().cross(m.normalize())
  if(up.length()<.04)throw Error('Choose vertical edges in different viewing directions.')
  up.normalize()
  const expected=new Vector3(0,1,0).applyMatrix3(roomSampleMatrix(settings))
  if(up.dot(expected)<0)up.negate()
  up.applyAxisAngle(new Vector3(0,1,0),MathUtils.degToRad(roomAnchorRotation(settings)))
  const pitch=MathUtils.radToDeg(Math.atan2(-up.z,up.y)),roll=MathUtils.radToDeg(Math.asin(MathUtils.clamp(up.x,-1,1)))
  if(Math.abs(pitch)>90||Math.abs(roll)>=89.99)throw Error('Vertical edges imply an unsupported camera tilt.')
  return relevelRoom(settings,pitch,roll)
}
// Bounded display-only RGB preview. The HDR pixels themselves are untouched.
export function roomPhotoPixels(texture,maxWidth=2048){
  const {data,width,height}=texture?.image??{}
  if(!data||!width||!height||data.length!==width*height*4)throw Error('The panorama is not ready for editing.')
  const w=Math.min(maxWidth,width),h=Math.max(1,Math.round(w*height/width)),pixels=new Uint8ClampedArray(w*h*4)
  const half=texture.type===HalfFloatType
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const sy=Math.min(height-1,Math.floor((y+.5)*height/h)),sx=Math.min(width-1,Math.floor((x+.5)*width/w))
    const src=((texture.flipY?sy:height-1-sy)*width+sx)*4,dst=(y*w+x)*4
    for(let c=0;c<3;c++){
      const value=Math.max(0,half?DataUtils.fromHalfFloat(data[src+c]):data[src+c])
      const mapped=value/(1+value)
      pixels[dst+c]=Math.round(255*(mapped<=.0031308?12.92*mapped:1.055*mapped**(1/2.4)-.055))
    }
    pixels[dst+3]=255
  }
  return {width:w,height:h,pixels}
}


// Select the nearest visible corner or edge on either perimeter. Corner
// handles take priority over lines; exact ties retain the selected perimeter.
export function hitRoomPerimeter([x,y],nodes,segments,width,tolerance,active){
  let best=null,distance=tolerance
  const consider=(hit,d)=>{
    if(d<distance||(best&&d===distance&&hit.key===active&&best.key!==active)){
      best=hit;distance=d
    }
  }
  for(const {key,index,p:[nx,ny]} of nodes){
    const dx=((x-nx+width/2)%width+width)%width-width/2
    consider({key,index,kind:'node'},Math.hypot(dx,y-ny))
  }
  if(best)return best
  for(const {key,index,p:a,q:b,t0,t1} of segments){
    const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy
    if(!length)continue
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/length))
    consider({key,index,kind:'edge',t:t0+(t1-t0)*t},Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t))
  }
  return best
}
