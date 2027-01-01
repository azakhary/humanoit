// Capture-relative polygons, in metres. X/Z are horizontal.
export const roomNodeLimit=32
export const isGroundedProjection=projection=>projection==='grounded'||projection==='room'
export function defaultRoom(){
  const floor=[[-3,-3],[3,-3],[3,3],[-3,3]]
  return {floor,ceiling:floor.map(p=>[...p]),ceilingEnabled:false,ceilingHeightMeters:3.5}
}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const area=p=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1]},0)/2
const onSegment=(a,b,p)=>Math.abs(cross(a,b,p))<1e-8&&p.every((v,i)=>v>=Math.min(a[i],b[i])-1e-8&&v<=Math.max(a[i],b[i])+1e-8)
function intersects(a,b,c,d){
  return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0||
    onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b)
}
export function insideRoomPolygon(p,points){
  let inside=false
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length]
    if(onSegment(a,b,p))return true
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside
  }
  return inside
}
function polygon(points,maxNodes=roomNodeLimit,minGap=.02){
  if(!Array.isArray(points)||points.length<3||points.length>maxNodes||
    points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>100)))
    throw Error('Room perimeter needs 3–32 corners within 100 m of the capture.')
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length]
    if(Math.hypot(a[0]-b[0],a[1]-b[1])<minGap)throw Error('Room corners must be at least 2 cm apart.')
    const c=points[(i+2)%points.length]
    if(onSegment(a,b,c)||onSegment(b,c,a))throw Error('Room perimeter edges cannot overlap.')
    for(let j=i+2;j<points.length;j++){
      if(i===0&&j===points.length-1)continue
      if(intersects(a,b,points[j],points[(j+1)%points.length]))throw Error('Room perimeter cannot cross itself.')
    }
  }
  if(Math.abs(area(points))<.01||!insideRoomPolygon([0,0],points)||
    points.some((p,i)=>onSegment(p,points[(i+1)%points.length],[0,0])))
    throw Error('The room perimeter must enclose the original photo capture.')
  return points.map(p=>[...p])
}
export function checkedRoom(room,cameraHeight=1.55){
  if(!room||typeof room!=='object'||Array.isArray(room)||Object.keys(room).some(k=>!['floor','ceiling','ceilingEnabled','ceilingHeightMeters','rotationAnchor','verticalWalls','ceilingHeightsMeters','floorParams','ceilingParams','ceilingRidges'].includes(k))||
    typeof room.ceilingEnabled!=='boolean'||!Number.isFinite(room.ceilingHeightMeters)||
    room.ceilingHeightMeters<Math.max(1,cameraHeight+.05)||room.ceilingHeightMeters>30)
    throw Error('Room wall height must be above the capture (1–30 m).')
  if(room.rotationAnchor!==undefined&&(!Number.isFinite(room.rotationAnchor)||Math.abs(room.rotationAnchor)>180))throw Error('Invalid room rotation anchor.')
  const floor=polygon(room.floor),ceiling=polygon(room.ceiling)
  if(Math.sign(area(floor))!==Math.sign(area(ceiling)))throw Error('Floor and ceiling corners must use the same order.')
  const independent=room.floorParams!==undefined||room.ceilingParams!==undefined
  if(independent){
    for(const [params,points] of [[room.floorParams,floor],[room.ceilingParams,ceiling]])
      if(!Array.isArray(params)||params.length!==points.length||Array.from(params).some((v,i)=>!Number.isFinite(v)||v<0||v>=1||(i&&v-params[i-1]<1e-7))||
        forward(params.at(-1),params[0])<1e-7)throw Error('Invalid perimeter correspondence.')
  }else if(floor.length!==ceiling.length)throw Error('Floor and ceiling need independent perimeter correspondence.')
  const heights=room.ceilingHeightsMeters
  if(heights!==undefined){
    if(!Array.isArray(heights)||heights.length!==ceiling.length||
      Array.from(heights).some(h=>!Number.isFinite(h)||h<Math.max(1,cameraHeight+.05)||h>30))
      throw Error('Each ceiling corner height must be above the capture (1–30 m).')
    triangulateRoomCeiling(ceiling,room.ceilingRidges)
  }
  const verticalWalls=room.verticalWalls
  if(verticalWalls!==undefined){
    if(!Array.isArray(verticalWalls)||verticalWalls.length!==floor.length||
      Array.from(verticalWalls).some(v=>typeof v!=='boolean'))throw Error('Invalid vertical wall constraints.')
    for(let i=0;i<ceiling.length;i++)if(roomCornerPlanes(room,i).some(p=>Math.abs(planeValue(ceiling[i],p))>1e-6))
      throw Error('Ceiling corners must align with their vertical wall planes.')
  }
  if(room.ceilingRidges!==undefined)triangulateRoomCeiling(ceiling,room.ceilingRidges)
  if(room.ceilingEnabled)roomWallTriangles(room)
  if(room.ceilingEnabled&&independent){
    const knots=[...room.floorParams,...room.ceilingParams].sort((a,b)=>a-b).filter((u,i,a)=>!i||u-a[i-1]>epsU)
    if(forward(knots.at(-1),knots[0])<epsU)knots.pop()
    const low=heights?Math.min(...heights):room.ceilingHeightMeters
    for(const y of [.25*low,.5*low,.75*low,cameraHeight])polygon(knots.map(u=>{
      const a=floorAt(room,u),[x,z,h]=topAt(room,u),t=y/h
      return [a[0]+(x-a[0])*t,a[1]+(z-a[1])*t]
    }),roomNodeLimit*2,1e-7)
  }
  if(room.ceilingEnabled&&!independent)for(const t of [.25,.5,.75]){
    const low=heights?Math.min(...heights):room.ceilingHeightMeters
    polygon(floor.map((p,i)=>p.map((v,j)=>v+(ceiling[i][j]-v)*t*low/(heights?.[i]??room.ceilingHeightMeters))))
  }
  return {floor,ceiling,ceilingEnabled:room.ceilingEnabled,ceilingHeightMeters:room.ceilingHeightMeters,
    ...(room.rotationAnchor===undefined?{}:{rotationAnchor:room.rotationAnchor}),
    ...(verticalWalls===undefined?{}:{verticalWalls:[...verticalWalls]}),
    ...(heights===undefined?{}:{ceilingHeightsMeters:[...heights]}),
    ...(independent?{floorParams:[...room.floorParams],ceilingParams:[...room.ceilingParams]}:{}),
    ...(room.ceilingRidges===undefined?{}:{ceilingRidges:room.ceilingRidges.map(p=>[...p])})}
}
// An omitted height array is the legacy flat-ceiling mode. Retain the
// shared height as the open-wall height when an authored roof is disabled.
export const roomCornerHeight=(room,index)=>room.ceilingHeightsMeters?.[index]??room.ceilingHeightMeters
export const roomMinimumHeight=room=>Math.min(room.ceilingHeightMeters,...(room.ceilingHeightsMeters??[]))
export function setRoomFlatCeiling(room,flat){
  if(flat){
    if(!room.ceilingHeightsMeters)return room
    const {ceilingHeightsMeters,...rest}=room
    const average=ceilingHeightsMeters.reduce((sum,h)=>sum+h,0)/ceilingHeightsMeters.length
    const height=Math.max(Math.min(...ceilingHeightsMeters),Math.min(Math.max(...ceilingHeightsMeters),Math.round(average*100)/100))
    return {...rest,ceilingHeightMeters:height}
  }
  return room.ceilingHeightsMeters?room:{...room,ceilingHeightsMeters:room.ceiling.map(()=>room.ceilingHeightMeters)}
}
export function setRoomCornerHeight(room,index,height){
  if(!room.ceilingEnabled||!room.ceilingHeightsMeters)return {...room,ceilingHeightMeters:height}
  return {...room,ceilingHeightsMeters:room.ceilingHeightsMeters.map((h,i)=>i===index?height:h)}
}
// Ear clipping in the horizontal roof outline, preserving even collinear
// boundary vertices: an intermediate vertex may have a different elevation
// and omitting it would leave a gap between the walls and roof triangles.
export function triangulateRoomCeiling(points,ridges=[]){
  const count=points.length
  if(!Array.isArray(ridges)||ridges.length>count-3)throw Error('Invalid ceiling ridges.')
  const pieces=[points.map((_,i)=>i)]
  for(const pair of ridges){
    if(!Array.isArray(pair)||pair.length!==2||pair.some(i=>!Number.isInteger(i)||i<0||i>=count))throw Error('Invalid ceiling ridge.')
    const [a,b]=pair
    if(a===b||(a+1)%count===b||(b+1)%count===a)throw Error('A ridge needs two non-adjacent ceiling nodes.')
    if(points.some((p,i)=>i!==a&&i!==b&&onSegment(points[a],points[b],p)))throw Error('A ridge cannot pass through another ceiling node.')
    for(let i=0;i<count;i++){const j=(i+1)%count;if(![a,b].includes(i)&&![a,b].includes(j)&&intersects(points[a],points[b],points[i],points[j]))throw Error('A ridge must stay inside the ceiling.')}
    if(!insideRoomPolygon(points[a].map((v,j)=>(v+points[b][j])/2),points))throw Error('A ridge must stay inside the ceiling.')
    const k=pieces.findIndex(ids=>ids.includes(a)&&ids.includes(b))
    if(k<0)throw Error('Ceiling ridges cannot cross.')
    const ids=pieces[k],ia=ids.indexOf(a),ib=ids.indexOf(b),lo=Math.min(ia,ib),hi=Math.max(ia,ib)
    if(hi-lo===1||hi-lo===ids.length-1)throw Error('Duplicate or crossing ceiling ridge.')
    pieces.splice(k,1,ids.slice(lo,hi+1),[...ids.slice(hi),...ids.slice(0,lo+1)])
  }
  return pieces.flatMap(ids=>triangulatePolygon(points,ids))
}
function triangulatePolygon(points,indices){
  const remaining=[...indices],triangles=[],sign=Math.sign(area(indices.map(i=>points[i]))),eps=1e-8
  const side=(a,b,c)=>sign*cross(points[a],points[b],points[c])
  while(remaining.length>3){
    let clipped=false
    for(let k=0;k<remaining.length;k++){
      const a=remaining[(k+remaining.length-1)%remaining.length],b=remaining[k],c=remaining[(k+1)%remaining.length]
      if(side(a,b,c)<=eps)continue
      if(remaining.some(i=>i!==a&&i!==b&&i!==c&&side(a,b,i)>=-eps&&side(b,c,i)>=-eps&&side(c,a,i)>=-eps))continue
      triangles.push([a,b,c]);remaining.splice(k,1);clipped=true;break
    }
    if(!clipped)throw Error('Cannot triangulate the ceiling perimeter.')
  }
  if(side(...remaining)<=eps)throw Error('Cannot triangulate the ceiling perimeter.')
  triangles.push(remaining)
  return triangles
}
// Store geometry in its original calibrated heading. Rotating it for
// rendering (rather than repeatedly editing corners) avoids accumulated drift.
export function roomAnchorRotation(settings={}){
  return settings.room?.rotationAnchor??settings.rotation??0
}
export function roomRotationDelta(settings={}){
  return ((settings.rotation??0)-roomAnchorRotation(settings))*Math.PI/180
}
export function worldRoom(settings){
  const room=settings.room,angle=roomRotationDelta(settings)
  if(!room||!angle)return room
  const c=Math.cos(angle),s=Math.sin(angle)
  const rotate=points=>points.map(([x,z])=>[c*x+s*z,-s*x+c*z])
  return {...room,floor:rotate(room.floor),ceiling:rotate(room.ceiling)}
}
// Ordered circular correspondence coordinates. Missing metadata means the
// legacy 1:1 perimeter; a virtual junction interpolates the opposite edge.
const wrap=u=>((u%1)+1)%1
const forward=(a,b)=>wrap(b-a)
const epsU=1e-7
export const roomParams=(room,key)=>room[key+'Params']??room[key].map((_,i)=>i/room[key].length)
const paramDistance=(a,b)=>Math.min(forward(a,b),forward(b,a))
function paramEdge(params,u){
  for(let i=0;i<params.length;i++){
    const j=(i+1)%params.length,t=forward(params[i],u),length=forward(params[i],params[j])
    if(t<length||t<epsU)return {i,j,t:t/length}
  }
  throw Error('Invalid perimeter correspondence.')
}
function floorAt(room,u){
  const params=roomParams(room,'floor')
  const exact=params.findIndex(p=>paramDistance(p,u)<epsU)
  if(exact>=0)return [...room.floor[exact]]
  const {i,j,t}=paramEdge(params,u),a=room.floor[i],b=room.floor[j]
  return a.map((v,k)=>v+(b[k]-v)*t)
}
function topAt(room,u){
  const params=roomParams(room,'ceiling')
  const exact=params.findIndex(p=>paramDistance(p,u)<epsU)
  if(exact>=0)return [...room.ceiling[exact],roomCornerHeight(room,exact)]
  const {i,j,t}=paramEdge(params,u),a=room.ceiling[i],b=room.ceiling[j]
  return [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),roomCornerHeight(room,i)+t*(roomCornerHeight(room,j)-roomCornerHeight(room,i))]
}
export function roomWallTop(room,i){
  const floor=roomParams(room,'floor'),ceiling=roomParams(room,'ceiling'),a=floor[i],b=floor[(i+1)%floor.length],span=forward(a,b)
  const inner=ceiling.map((u,j)=>({t:forward(a,u),j})).filter(p=>p.t>epsU&&p.t<span-epsU).sort((a,b)=>a.t-b.t)
  return [topAt(room,a),...inner.map(({j})=>[...room.ceiling[j],roomCornerHeight(room,j)]),topAt(room,b)]
}
function wallPlane(room,i){
  const a=room.floor[i],b=room.floor[(i+1)%room.floor.length],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz)
  const normal=[-dz/length,dx/length]
  return {normal,offset:normal[0]*a[0]+normal[1]*a[1],wallIndex:i}
}
const planeValue=(p,plane)=>p[0]*plane.normal[0]+p[1]*plane.normal[1]-plane.offset
function overlap(a,b,c,d){
  const span=forward(a,b),length=forward(c,d),start=forward(a,c)
  return Math.max(0,Math.min(span,start+length)-start,Math.min(span,start+length-1)-Math.max(0,start-1))>epsU
}
// A roof edge overlapping a locked wall must lie in that wall plane,
// even if a virtual (floor-only) junction lies inside the edge.
export function roomCornerPlanes(room,index){
  if(!room.verticalWalls?.some(Boolean))return []
  const cp=roomParams(room,'ceiling'),fp=roomParams(room,'floor'),u=cp[index],prev=cp[(index+cp.length-1)%cp.length],next=cp[(index+1)%cp.length]
  const planes=[]
  for(let i=0;i<fp.length;i++)if(room.verticalWalls[i]&&(overlap(fp[i],fp[(i+1)%fp.length],prev,u)||overlap(fp[i],fp[(i+1)%fp.length],u,next))){
    const plane=wallPlane(room,i)
    if(!planes.some(p=>Math.abs(p.normal[0]*plane.normal[1]-p.normal[1]*plane.normal[0])<1e-10&&
      Math.abs(p.offset-(p.normal[0]*plane.normal[0]+p.normal[1]*plane.normal[1])*plane.offset)<1e-7))planes.push(plane)
  }
  return planes
}
export function constrainRoomPoint(point,planes){
  if(!planes.length||planes.every(p=>Math.abs(planeValue(point,p))<1e-9))return [...point]
  const p=planes[0],q=planes.find(v=>Math.abs(p.normal[0]*v.normal[1]-p.normal[1]*v.normal[0])>1e-10)
  let result
  if(q){
    const [a,b]=p.normal,[c,d]=q.normal,det=a*d-b*c
    result=[(p.offset*d-b*q.offset)/det,(a*q.offset-p.offset*c)/det]
  }else{
    const error=planeValue(point,p)
    result=point.map((v,i)=>v-error*p.normal[i])
  }
  if(planes.some(v=>Math.abs(planeValue(result,v))>1e-6))throw Error('Wall planes conflict. Add a ceiling corner at the floor junction or unlock a wall.')
  return result
}
export function constrainRoomCeiling(room){
  const ceiling=room.ceiling.map((p,i)=>constrainRoomPoint(p,roomCornerPlanes(room,i)))
  if(ceiling.some((p,i)=>Math.hypot(p[0]-ceiling[(i+1)%ceiling.length][0],p[1]-ceiling[(i+1)%ceiling.length][1])<.02&&
    roomCornerPlanes(room,i).length&&roomCornerPlanes(room,(i+1)%ceiling.length).length))
    throw Error('Wall planes conflict. Add a ceiling corner at the floor junction or unlock a wall.')
  return {...room,ceiling}
}
export function roomCornerLocked(room,index){return roomCornerPlanes(room,index).length>0}
export function setRoomWallVertical(room,index,enabled){
  const verticalWalls=room.verticalWalls?[...room.verticalWalls]:room.floor.map(()=>false)
  if(!Number.isInteger(index)||index<0||index>=verticalWalls.length||typeof enabled!=='boolean')throw Error('Invalid wall selection.')
  verticalWalls[index]=enabled
  return constrainRoomCeiling({...room,verticalWalls})
}
export function moveRoomCorner(room,key,index,point){
  const points=room[key].map((p,i)=>i===index?[...point]:p),copy={...room,[key]:points}
  if(key==='ceiling')points[index]=constrainRoomPoint(point,roomCornerPlanes(copy,index))
  else if(!room.ceilingEnabled&&!room.floorParams&&room.floor.length===room.ceiling.length&&room.ceiling.every((p,i)=>p.every((v,j)=>v===room.floor[i][j])))copy.ceiling=points.map(p=>[...p])
  return key==='floor'?constrainRoomCeiling(copy):copy
}
// Each outline can be edited independently. A new node near an existing
// opposite knot snaps to its correspondence (not its position).
export function editRoomPerimeter(room,key,index,t){
  const points=room[key].map(p=>[...p]),params=[...roomParams(room,key)],other=roomParams(room,key==='floor'?'ceiling':'floor')
  const copy={...room,floorParams:[...roomParams(room,'floor')],ceilingParams:[...roomParams(room,'ceiling')]}
  let at=index
  if(t===undefined){
    points.splice(index,1);params.splice(index,1)
    if(key==='ceiling'&&room.ceilingHeightsMeters){const h=[...room.ceilingHeightsMeters];h.splice(index,1);copy.ceilingHeightsMeters=h}
    if(key==='ceiling'&&room.ceilingRidges)copy.ceilingRidges=room.ceilingRidges.filter(pair=>!pair.includes(index)).map(pair=>pair.map(i=>i>index?i-1:i)).filter(([a,b])=>Math.abs(a-b)!==1&&Math.abs(a-b)!==points.length-1)
  }else{
    const j=(index+1)%points.length,a=params[index],span=forward(a,params[j])
    let u=wrap(a+t*span)
    const near=other.find(v=>forward(a,v)>epsU&&forward(a,v)<span-epsU&&paramDistance(v,u)<Math.min(.015,span*.08))
    if(near!==undefined){u=near;t=forward(a,u)/span}
    const point=points[index].map((v,k)=>v+(points[j][k]-v)*t)
    // A seam insertion may belong before index zero.
    at=params.findIndex(v=>v>u);if(at<0)at=params.length
    points.splice(at,0,point);params.splice(at,0,u)
    if(key==='ceiling'&&room.ceilingHeightsMeters){const h=[...room.ceilingHeightsMeters];h.splice(at,0,h[index]+(h[j]-h[index])*t);copy.ceilingHeightsMeters=h}
    if(key==='ceiling'&&room.ceilingRidges)copy.ceilingRidges=room.ceilingRidges.map(pair=>pair.map(i=>i>=at?i+1:i))
  }
  copy[key]=points;copy[key+'Params']=params
  if(key==='floor'&&room.verticalWalls){
    const flags=[...room.verticalWalls]
    if(t===undefined){const prev=(index+flags.length-1)%flags.length;flags[prev]=flags[prev]&&flags[index];flags.splice(index,1)}
    else flags.splice(at,0,flags[index])
    copy.verticalWalls=flags
  }
  if(copy.ceilingRidges?.length===0)delete copy.ceilingRidges
  return constrainRoomCeiling(copy)
}
export function toggleRoomRidge(room,a,b){
  if(a>b)[a,b]=[b,a]
  const ridges=(room.ceilingRidges??[]).filter(pair=>pair[0]!==a||pair[1]!==b)
  if(ridges.length===(room.ceilingRidges??[]).length)ridges.push([a,b])
  const copy={...room}
  if(ridges.length)copy.ceilingRidges=ridges
  else delete copy.ceilingRidges
  return copy
}
// Physical wall faces (floor endpoints, then roof chain in reverse). Face
// triangulation uses the wall's longitudinal/elevation plane and keeps the
// virtual junctions shared by the adjacent wall faces.
export const roomWallTriangleLimit=roomNodeLimit*3
export function roomWallFace(room,i){
  const a=room.floor[i],b=room.floor[(i+1)%room.floor.length]
  const upper=room.ceilingEnabled?roomWallTop(room,i):[[...a,room.ceilingHeightMeters],[...b,room.ceilingHeightMeters]]
  return [[a[0],0,a[1]],[b[0],0,b[1]],...upper.reverse().map(([x,z,h])=>[x,h,z])]
}
export function roomWallTriangles(room){
  const result=[]
  for(let i=0;i<room.floor.length;i++){
    const face=roomWallFace(room,i),a=face[0],b=face[1],dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)
    const projected=face.map(p=>[((p[0]-a[0])*dx+(p[2]-a[2])*dz)/length,p[1]])
    for(let j=0;j<projected.length;j++)for(let k=j+2;k<projected.length;k++){
      if(j===0&&k===projected.length-1)continue
      if(intersects(projected[j],projected[(j+1)%projected.length],projected[k],projected[(k+1)%projected.length]))
        throw Error('A wall face crosses itself. Adjust the perimeter or unlock the wall.')
    }
    // Preserve the established diagonal on convex four-vertex walls.
    const convex=projected.length===4&&projected.every((p,j)=>cross(p,projected[(j+1)%4],projected[(j+2)%4])>1e-8)
    const triangles=convex?[[0,1,2],[0,2,3]]:triangulateRoomCeiling(projected)
    for(const ids of triangles)result.push({wallIndex:i,vertices:ids.map(j=>face[j])})
  }
  return result
}
export function roomGeometry(room){
  return {walls:roomWallTriangles(room),roof:room.ceilingEnabled&&room.ceilingHeightsMeters?triangulateRoomCeiling(room.ceiling,room.ceilingRidges):[]}
}
export function editRoomTopology(room,index,t){
  if(room.floorParams)throw Error('Choose a floor or ceiling perimeter.')
  const copy={...room}
  for(const key of ['floor','ceiling']){
    const points=room[key].map(p=>[...p])
    if(t===undefined)points.splice(index,1)
    else{
      const a=points[index],b=points[(index+1)%points.length]
      points.splice(index+1,0,a.map((v,j)=>v+(b[j]-v)*t))
    }
    copy[key]=points
  }
  if(room.ceilingHeightsMeters){
    const heights=[...room.ceilingHeightsMeters]
    if(t===undefined)heights.splice(index,1)
    else heights.splice(index+1,0,heights[index]+(heights[(index+1)%heights.length]-heights[index])*t)
    copy.ceilingHeightsMeters=heights
  }
  if(room.verticalWalls){
    const flags=[...room.verticalWalls]
    if(t===undefined){
      const previous=(index+flags.length-1)%flags.length
      flags[previous]=flags[previous]&&flags[index]
      flags.splice(index,1)
    }else flags.splice(index+1,0,flags[index])
    copy.verticalWalls=flags
  }
  return copy
}
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
function triangleRay(p,d,a,b,c){
  const e=sub(b,a),f=sub(c,a),h=cross3(d,f),det=dot(e,h)
  if(Math.abs(det)<1e-7)return Infinity
  const s=sub(p,a),u=dot(s,h)/det,q=cross3(s,e),v=dot(d,q)/det,t=dot(f,q)/det
  return u>=-1e-7&&v>=-1e-7&&u+v<=1+1e-7&&t>1e-6?t:Infinity
}
// Mirrors the background shader. Return the nearest bounded surface, or
// null for a ray through an open ceiling. Direction is a unit world ray.
export function roomRay(p,d,room,height,geometry=roomGeometry(room),withNormal=false){
  let t=Infinity,surface=null,wallIndex=null,normal=null
  const faceNormal=(a,b,c)=>{
    const u=b.map((v,i)=>v-a[i]),v=c.map((v,i)=>v-a[i])
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
    const length=Math.hypot(...n),sign=n.reduce((sum,x,i)=>sum+x*d[i],0)>0?-1:1
    return n.map(x=>x*sign/length)
  }
  const floorY=-height
  const top=room.ceilingEnabled?room.ceiling:room.floor
  const at=k=>p.map((v,i)=>v+k*d[i])
  const plane=(y,points,name)=>{
    if(Math.abs(d[1])<1e-7)return
    const k=(y-p[1])/d[1],hit=at(k)
    if(k>1e-6&&k<t&&insideRoomPolygon([hit[0],hit[2]],points)){t=k;surface=name;if(withNormal)normal=name==='floor'?[0,1,0]:[0,-1,0]}
  }
  plane(floorY,room.floor,'floor')
  const point=(p,y)=>[p[0],y,p[1]]
  const upper=top.map((p,i)=>point(p,(room.ceilingEnabled?roomCornerHeight(room,i):room.ceilingHeightMeters)-height))
  if(room.ceilingEnabled){
    if(room.ceilingHeightsMeters){
      for(const [a,b,c] of geometry.roof){
        const k=triangleRay(p,d,upper[a],upper[b],upper[c])
        if(k<t){t=k;surface='ceiling';if(withNormal)normal=faceNormal(upper[a],upper[b],upper[c])}
      }
    }else plane(room.ceilingHeightMeters-height,top,'ceiling')
  }
  for(const {vertices,wallIndex:index} of geometry.walls){
    const [a,b,c]=vertices.map(v=>[v[0],v[1]-height,v[2]])
    const k=triangleRay(p,d,a,b,c)
    if(k<t){t=k;surface='wall';wallIndex=index;if(withNormal)normal=faceNormal(a,b,c)}
  }
  return surface?{surface,point:at(t),distance:t,...(surface==='wall'?{wallIndex}:{}),...(withNormal?{normal}:{})}:null
}
