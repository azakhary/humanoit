// Radiance headers permit comment lines. Keep our namespaced payload on
// short ASCII comment lines so ordinary RGBE readers ignore it; do not
// re-encode pixels, modify unrelated header fields, or hash a file into itself.
import {backgroundLimit,checkedCalibration,hdriShadowDefaults} from './background-settings.js'
import {validLightProbe} from './hdr-light-probe.js'
import {panoramaSize} from './background-texture.js'

const prefix='# HUMANOIT_SCENE_'
const begin=prefix+'BEGIN',end=prefix+'END',data=prefix+'DATA '
const limit=16384,headerLimit=65536,encodedLimit=4*Math.ceil(limit/3)
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true})
const error=()=>Error('Invalid embedded Humanoit HDR scene metadata.')
function header(raw){
  if(!(raw instanceof Uint8Array)||!raw.length||raw.length>backgroundLimit)throw Error('Invalid HDR file size.')
  const {width,height}=panoramaSize(raw,'hdr')
  // Only inspect header lines, never decode binary RGBE scanlines.
  const scan=raw.subarray(0,headerLimit)
  let pos=0,blank=-1,resolution=-1,first=-1,last=-1,closed=false,encoded=''
  const text=new TextDecoder()
  while(pos<scan.length){
    const start=pos,nl=scan.indexOf(10,pos)
    if(nl<0||nl>=headerLimit)break
    pos=nl+1
    const line=text.decode(raw.subarray(start,nl)).replace(/\r$/,'')
    if(/^-Y\s+\d+\s+\+X\s+\d+\s*$/.test(line)){
      resolution=start;break
    }
    if(line==='')blank=start
    if(line===begin){
      if(first!==-1||blank!==-1)throw error()
      first=start
    }else if(line.startsWith(data)){
      if(first===-1||closed||blank!==-1)throw error()
      const chunk=line.slice(data.length)
      if(!/^[A-Za-z0-9+/=]{1,96}$/.test(chunk))throw error()
      encoded+=chunk
      if(encoded.length>encodedLimit)throw error()
    }else if(line===end){
      if(first===-1||closed||!encoded||blank!==-1)throw error()
      last=pos;closed=true
    }else if(line.startsWith(prefix)||first!==-1&&!closed)throw error()
  }
  if(resolution===-1||first!==-1&&!closed)throw error()
  return {insert:blank===-1?resolution:blank,resolution,first,last,encoded,width,height,
    newline:scan[scan.indexOf(10)-1]===13?'\r\n':'\n'}
}
function assetFor(raw,h){
  return {id:'0'.repeat(64),name:'embedded.hdr',format:'hdr',size:raw.length,width:h.width,height:h.height}
}
function unpack(h,raw){
  if(!h.encoded)return null
  let item
  try{
    const binary=atob(h.encoded)
    if(binary.length>limit||btoa(binary)!==h.encoded)throw error()
    item=JSON.parse(decoder.decode(Uint8Array.from(binary,c=>c.charCodeAt(0))))
  }catch{throw error()}
  if(!item||item.version!==1||!item.settings||Object.hasOwn(item.settings,'id')||
    Object.keys(item).some(k=>!['version','settings','metadata','fov'].includes(k)))throw error()
  const asset=assetFor(raw,h)
  const checked=checkedCalibration({...item,version:3,id:asset.id,settings:{...item.settings,id:asset.id}},asset)
  const {id,...settings}=checked.settings
  return {version:1,settings,...(checked.fov===undefined?{}:{fov:checked.fov}),
    ...(checked.metadata===undefined?{}:{metadata:checked.metadata})}
}
// A separate namespaced block keeps the original scene wire format readable
// by Humanoit versions which do not know about HDRI shadows.
const shadowPrefix='# HUMANOIT_HDR_SHADOW_'
const roomPrefix='# HUMANOIT_HDR_ROOM_'
function optionalBlock(raw,h,blockPrefix,validate){
  const parts=[];let start=-1,stop=-1,invalid=false,pos=0
  const text=new TextDecoder()
  while(pos<h.resolution){
    const at=pos,nl=raw.indexOf(10,pos)
    if(nl<0||nl>=h.resolution)break
    pos=nl+1
    const line=text.decode(raw.subarray(at,nl)).replace(/\r$/,'')
    if(line===blockPrefix+'BEGIN'){
      if(start!==-1)invalid=true
      else start=at
    }else if(line.startsWith(blockPrefix+'DATA ')){
      const part=line.slice((blockPrefix+'DATA ').length)
      if(start<0||stop>=0||!/^[A-Za-z0-9+/=]{1,96}$/.test(part))invalid=true
      else parts.push(part)
    }else if(line===blockPrefix+'END'){
      if(start<0||stop>=0)invalid=true
      else stop=pos
    }else if((start>=0&&stop<0)||line.startsWith(blockPrefix))invalid=true
  }
  if(start<0||stop<0||invalid)return {start,stop,valid:false}
  try{
    const encoded=parts.join('')
    if(encoded.length>encodedLimit)throw error()
    const binary=atob(encoded)
    if(binary.length>limit||btoa(binary)!==encoded)throw error()
    const result=JSON.parse(decoder.decode(Uint8Array.from(binary,c=>c.charCodeAt(0))))
    if(result?.version!==1||!validate(result))throw error()
    return {start,stop,valid:true,result}
  }catch{return {start,stop,valid:false}}
}
const shadowBlock=(raw,h)=>optionalBlock(raw,h,shadowPrefix,result=>!!result.settings&&!Object.keys(result.settings).some(k=>!Object.hasOwn(hdriShadowDefaults,k)))
const roomBlock=(raw,h)=>optionalBlock(raw,h,roomPrefix,result=>!!result.room&&['room','grounded','infinite'].includes(result.projection)&&Object.keys(result).every(k=>['version','room','projection'].includes(k)))
export function readEmbeddedHdrScene(raw){
  const h=header(raw),scene=unpack(h,raw)
  if(!scene)return null
  const asset=assetFor(raw,h)
  let settings=scene.settings
  const merge=extra=>{
    try{
      const checked=checkedCalibration({version:3,id:asset.id,settings:{...settings,...extra,id:asset.id}},asset)
      const {id,...rest}=checked.settings
      settings=rest
    }catch{} // An optional extension cannot break the base scene.
  }
  const block=shadowBlock(raw,h)
  if(block.valid)merge({...block.result.settings,hdriShadowResolution:block.result.resolution??block.result.settings.hdriShadowResolution??hdriShadowDefaults.hdriShadowResolution})
  const room=roomBlock(raw,h)
  if(room.valid)merge({room:room.result.room,projection:room.result.projection})
  return {...scene,settings}
}
export async function hdrPixelDigest(raw){
  const h=header(raw)
  const digest=await crypto.subtle.digest('SHA-256',raw.subarray(h.resolution))
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function verifiedEmbeddedLightProbe(raw){
  try{
    const block=shadowBlock(raw,header(raw)),probe=block.result?.probe
    if(block.valid&&validLightProbe(probe)&&/^[a-f0-9]{64}$/.test(probe.pixelDigest)&&probe.pixelDigest===await hdrPixelDigest(raw))
      return {version:probe.version,regions:probe.regions,ambient:probe.ambient}
  }catch{}
  return null
}
function encodeShadowBlock(h,settings,probe){
  // Always record the selected quality, even if it is the current default.
  // Portable HDRs must not change quality when opened by a version with a
  // different default (older versions of this extension default to Off).
  // Keep resolution outside the legacy settings object so older shadow
  // readers can still restore quality, strength, softness and the probe.
  const {hdriShadowResolution,...legacySettings}=settings
  const payload={version:1,settings:legacySettings,resolution:hdriShadowResolution,...(validLightProbe(probe)&&/^[a-f0-9]{64}$/.test(probe.pixelDigest)?{probe}:{})}
  return encodeOptionalBlock(h,shadowPrefix,payload)
}
function encodeOptionalBlock(h,blockPrefix,payload){
  const bytes=encoder.encode(JSON.stringify(payload))
  if(bytes.length>limit)return null
  const b64=btoa(String.fromCharCode(...bytes))
  const lines=[blockPrefix+'BEGIN',...b64.match(/.{1,96}/g).map(part=>blockPrefix+'DATA '+part),blockPrefix+'END']
  return encoder.encode(lines.join(h.newline)+h.newline)
}
// Convert an embedded record to a local, exact-content-ID calibration only
// after the asset itself has been imported and its hash calculated.
export function embeddedCalibration(scene,asset){
  if(!scene)return null
  if(asset.format!=='hdr'||scene.version!==1)throw error()
  return checkedCalibration({...scene,version:3,id:asset.id,settings:{...scene.settings,id:asset.id}},asset)
}
export function embedHdrScene(raw,asset,record,probe){
  const h=header(raw)
  // Reject damaged existing metadata rather than silently overwriting it.
  unpack(h,raw)
  if(asset.format!=='hdr'||asset.size!==raw.length||asset.width!==h.width||asset.height!==h.height)throw Error('HDR attachment does not match the original file.')
  const valid=checkedCalibration(record,asset),{id,...settings}=valid.settings
  const {room,projection}=settings
  delete settings.room
  if(projection==='room')settings.projection='grounded' // legacy readers retain the dome
  const shadowSettings=Object.fromEntries(Object.keys(hdriShadowDefaults).map(k=>[k,settings[k]]))
  for(const key of Object.keys(hdriShadowDefaults))delete settings[key]
  // The old wire field remains only for legacy calibration compatibility.
  const scene={version:1,settings,...(valid.fov===undefined?{}:{fov:valid.fov}),
    ...(valid.metadata===undefined?{}:{metadata:valid.metadata})}
  const bytes=encoder.encode(JSON.stringify(scene))
  if(bytes.length>limit)throw Error('Embedded scene metadata exceeds 16 KiB.')
  const b64=btoa(String.fromCharCode(...bytes))
  const lines=[begin,...b64.match(/.{1,96}/g).map(part=>data+part),end]
  const block=encoder.encode(lines.join(h.newline)+h.newline)
  const start=h.first===-1?h.insert:h.first,stop=h.last===-1?start:h.last
  const existing=shadowBlock(raw,h),existingRoom=roomBlock(raw,h)
  if(existing.start>=0&&!existing.valid)throw Error('Invalid embedded HDR shadow metadata.')
  if(existingRoom.start>=0&&!existingRoom.valid)throw Error('Invalid embedded HDR room metadata.')
  const from=existing.start<0?h.insert:existing.start,to=existing.stop<0?from:existing.stop
  const roomFrom=existingRoom.start<0?h.insert:existingRoom.start,roomTo=existingRoom.stop<0?roomFrom:existingRoom.stop
  const roomData=room?encodeOptionalBlock(h,roomPrefix,{version:1,projection,room}):new Uint8Array(0)
  if(!roomData)throw Error('Embedded HDR room metadata exceeds 16 KiB.')
  const delta=block.length-(stop-start)-(to-from)+roomData.length-(roomTo-roomFrom)
  const resolutionEnd=raw.indexOf(10,h.resolution)+1
  const fits=shadow=>shadow&&resolutionEnd+delta+shadow.length<=headerLimit&&raw.length+delta+shadow.length<=backgroundLimit
  let shadow=encodeShadowBlock(h,shadowSettings,probe??existing.result?.probe)
  // Include the room in the combined limit. The optional probe may be
  // dropped, but authored calibration must never be silently omitted.
  if(!fits(shadow))shadow=encodeShadowBlock(h,shadowSettings)
  if(!fits(shadow))throw Error('Calibrated HDR exceeds the supported file or header size.')
  // Replace all three comment blocks in one pass. RGBE files can be 576 MiB.
  const out=new Uint8Array(raw.length+delta+shadow.length)
  let read=0,write=0
  for(const [a,b,bytes] of [[start,stop,block],[from,to,shadow],[roomFrom,roomTo,roomData]].sort((x,y)=>x[0]-y[0])){
    out.set(raw.subarray(read,a),write);write+=a-read
    out.set(bytes,write);write+=bytes.length;read=b
  }
  out.set(raw.subarray(read),write)
  return out
}
