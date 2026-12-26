// A converted GNM package: a gzip stream of a JSON table followed by aligned
// little-endian typed arrays. See services/gnm-convert.mjs.
import {gunzipSync,gzipSync} from 'fflate'

const magic=0x314d4e47
const types={u8:Uint8Array,i16:Int16Array,u32:Uint32Array,f32:Float32Array}

export function packArchive(meta,arrays){
  let length=0
  const table={},list=Object.entries(arrays)
  for(const [name,value] of list){
    const type=Object.keys(types).find(key=>value instanceof types[key])
    if(!type)throw Error('Unsupported array '+name)
    table[name]=[type,length,value.length]
    length+=Math.ceil(value.byteLength/4)*4
  }
  let json=new TextEncoder().encode(JSON.stringify({...meta,format:1,arrays:table}))
  const header=Math.ceil(json.length/4)*4
  const out=new Uint8Array(8+header+length)
  const view=new DataView(out.buffer)
  view.setUint32(0,magic,true)
  view.setUint32(4,header,true)
  out.fill(32,8,8+header)
  out.set(json,8)
  for(const [name,value] of list)
    out.set(new Uint8Array(value.buffer,value.byteOffset,value.byteLength),8+header+table[name][1])
  return gzipSync(out,{level:6,mtime:0})
}

export function unpackArchive(bytes){
  const raw=gunzipSync(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes))
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
  if(raw.byteLength<8||view.getUint32(0,true)!==magic)throw Error('Not a converted GNM package.')
  const header=view.getUint32(4,true)
  const meta=JSON.parse(new TextDecoder().decode(raw.subarray(8,8+header)))
  if(meta.format!==1)throw Error('Unsupported GNM package version.')
  const start=raw.byteOffset+8+header
  const result={...meta}
  delete result.arrays
  for(const [name,[type,offset,count]] of Object.entries(meta.arrays)){
    const kind=types[type]
    if(!kind||offset<0||8+header+offset+count*kind.BYTES_PER_ELEMENT>raw.byteLength)throw Error('Malformed GNM package.')
    result[name]=new kind(raw.buffer,start+offset,count)
  }
  return result
}

// The vertices of a published group with more than a weight, which goes to 255.
export function groupVertices({groupNames,groupOffsets,groupIds,groupWeights},name,above=127){
  const g=groupNames.indexOf(name)
  if(g<0)throw Error('The GNM body has no vertex group '+name)
  return Array.from(groupIds.subarray(groupOffsets[g],groupOffsets[g+1])).filter((_,k)=>groupWeights[groupOffsets[g]+k]>above)
}
