/*
 * Local data reader from SamG-Coder, OpenDLSS-NR-WebCuda, src/dll-model.js.
 * Static parser adapted for pinned input only. No DLL execution. No disk cache.
 * Upstream reader source SHA-256 0BB6E82150F1F28B3564F6A81C03ACAD6C418EEC3FC7C5D35BACB8E2AC1152D5
 *
MIT License

Copyright (c) 2026 SamG-Coder

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

// Static PE resource parsing only: no DLL loading, native execution, or network requests.
function reader(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const bounds=(offset,size)=>{
    if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(size)||offset<0||size<0||offset+size>bytes.length)throw Error('The DLL or weight resource is truncated.');
  };
  return {
    bounds,
    u16:o=>{bounds(o,2);return view.getUint16(o,true);},
    u32:o=>{bounds(o,4);return view.getUint32(o,true);},
    u64:o=>{bounds(o,8);const n=Number(view.getBigUint64(o,true));if(!Number.isSafeInteger(n))throw Error('Weight record is too large.');return n;},
    text:(o,n,encoding='utf-8')=>{bounds(o,n);return new TextDecoder(encoding,{fatal:true}).decode(bytes.subarray(o,o+n));},
  };
}

function weightResource(bytes) {
  const r=reader(bytes);
  if(r.u16(0)!==0x5a4d)throw Error('Choose nvngx_dlssnr.dll: this file is not a Windows DLL.');
  const pe=r.u32(60);
  if(r.u32(pe)!==0x4550||r.u16(pe+4)!==0x8664)throw Error('Expected a 64-bit NVIDIA DLL.');
  const opt=pe+24,optSize=r.u16(pe+20);r.bounds(opt,optSize);
  if(optSize<136||r.u16(opt)!==0x20b||r.u32(opt+108)<3)throw Error('The DLL has no valid resource directory.');
  const sections=[],table=opt+optSize;
  for(let i=0;i<r.u16(pe+6);i++) {
    const s=table+i*40;r.bounds(s,40);
    sections.push({rva:r.u32(s+12),size:r.u32(s+16),offset:r.u32(s+20)});
  }
  function offset(rva,size) {
    const s=sections.find(s=>rva>=s.rva&&rva+size<=s.rva+s.size);
    if(!s)throw Error('The DLL resource points outside its data sections.');
    const p=s.offset+rva-s.rva;r.bounds(p,size);return p;
  }
  const rootSize=r.u32(opt+132),root=offset(r.u32(opt+128),rootSize),found=[];
  function resourceOffset(relative,size) {
    if(relative<0||relative+size>rootSize)throw Error('Invalid DLL resource directory offset.');
    return root+relative;
  }
  function walk(relative,keys,seen=new Set()) {
    if(keys.length>3||seen.has(relative))throw Error('Invalid DLL resource tree.');
    seen=new Set(seen).add(relative);
    const d=resourceOffset(relative,16),count=r.u16(d+12)+r.u16(d+14);resourceOffset(relative+16,count*8);
    for(let i=0;i<count;i++) {
      const p=d+16+i*8,k=r.u32(p),v=r.u32(p+4);let key=k;
      if(k&0x80000000) {
        const rel=k&0x7fffffff,s=resourceOffset(rel,2),length=r.u16(s)*2;
        key=r.text(resourceOffset(rel+2,length),length,'utf-16le');
      }
      if(v&0x80000000)walk(v&0x7fffffff,[...keys,key],seen);
      else {
        const e=resourceOffset(v,16),size=r.u32(e+4),p=offset(r.u32(e),size);
        if(keys[0]===10&&keys[1]==='WEIGHTS_HT')found.push(bytes.subarray(p,p+size));
      }
    }
  }
  walk(0,[]);
  if(found.length!==1)throw Error('This DLL does not contain the supported WEIGHTS_HT model. Choose nvngx_dlssnr.dll (310.8.0), not the Streamline wrapper.');
  return found[0];
}

function parseWeights(bytes) {
  const r=reader(bytes);
  if(r.u64(0)!==bytes.length)throw Error('Embedded model length does not match its header.');
  let p=8;const records=[],names=new Set();
  while(p<bytes.length) {
    const length=r.u64(p);p+=8;
    if(length<1||length>128)throw Error('Invalid tensor name length.');
    const name=r.text(p,length);p+=length;
    const match=/^block(\d+)\.layer(\d+)\.(layer|blend_scale)$/.exec(name);
    if(!match||names.has(name))throw Error('Invalid or duplicate tensor: '+name);names.add(name);
    const size=r.u64(p);p+=8;const total=r.u64(p),dataLength=r.u64(p+8);r.bounds(p,size);
    if(size!==total||size!==dataLength+40||dataLength<2||dataLength%2||r.u32(p+16)!==1)throw Error('Unsupported tensor encoding: '+name);
    const tail=p+20+dataLength;
    if(r.u64(tail)!==0||r.u64(tail+8)!==1||r.u32(tail+16)*2!==dataLength)throw Error('Unsupported tensor metadata: '+name);
    records.push({name,block:Number(match[1]),layer:Number(match[2]),parameter:match[3],bytes:bytes.subarray(p+20,p+20+dataLength)});p+=size;
  }
  if(records.length!==153||new Set(records.map(t=>t.block)).size!==71||records.some(t=>t.block>70))throw Error('This DLL does not contain the supported 71-block, 153-tensor network.');
  return records;
}


const PIN='2bc19bc09a7b89dd44f73e2ac0108fcc586e2154bdd0830f242f4f040e28789f'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function readLocal(modelFile){
 const dll=readFileSync(modelFile)
 if(dll.length!==266424944 || sha(dll)!==PIN)throw Error('Expected the pinned signed NVIDIA NR resource. Local bytes do not match.')
 const resource=weightResource(dll)
 const records=parseWeights(resource)
 return {resource,records}
}

const RESOURCE_HASH='836f445d06ecd2e59bb9f17b84b91c143396fd76ccda1c9dc7fe81d5edd548f4'
// Stages group neighboring blocks only. A ViT block ends on a two-byte boundary,
// so give each its own storage buffer. GPU padding is supplied by Model.load.
const GROUP_ENDS=[4,8,14,22,30,31,32,33,34,35,36,37,38,47,55,61,65,70]

/**
 * Read the local signed release by its known SHA-256 and return ordinary stage
 * files in memory only. Use the returned Map as an exact lookup, never as paths.
 * Call once per local session, and keep the result out of logs and disk caches.
 * The DLL and weights remain subject to their owner's separate terms.
 */
export function loadWeights(modelFile) {
  const {resource,records}=readLocal(modelFile)
  if(resource.length!==147695410 || sha(resource)!==RESOURCE_HASH)
    throw Error('Unexpected WEIGHTS_HT bytes in the local model')
  const stages=new Map()
  const tensors=[]
  const manifest={
    source:{file:'nvngx_dlssnr.dll',version:'310.9.16.0',sha256:PIN,resource:'WEIGHTS_HT',resourceSha256:RESOURCE_HASH},
    totals:{blockCount:71,tensorCount:records.length,packedByteLength:0},
    stages:[],tensors
  }
  let start=0
  for (const end of GROUP_ENDS) {
    const id=manifest.stages.length
    const file='stages/'+String(id).padStart(2,'0')+'.bin'
    const group=records.filter(r=>r.block>=start && r.block<=end)
    // Store the two-byte scalars last so all matrix starts are word aligned.
    group.sort((a,b)=>a.block-b.block || (a.bytes.length%4)-(b.bytes.length%4) || a.layer-b.layer ||
      Number(a.parameter==='blend_scale')-Number(b.parameter==='blend_scale'))
    const packedByteLength=group.reduce((n,r)=>n+r.bytes.length,0)
    if(!packedByteLength || packedByteLength>32*1024*1024)
      throw Error('Unsupported model stage size')
    const data=Buffer.alloc(packedByteLength)
    let stageOffset=0
    for (const {name,block,layer,parameter,bytes} of group) {
      const byteLength=bytes.length
      if (stageOffset%4) throw Error('Unaligned tensor offset: '+name)
      data.set(bytes,stageOffset)
      tensors.push({name,block,layer,parameter,stage:id,stageOffset,byteLength})
      stageOffset+=byteLength
    }
    stages.set(file,data)
    manifest.stages.push({id,file,packedByteLength,sha256:sha(data)})
    manifest.totals.packedByteLength+=packedByteLength
    start=end+1
  }
  if (tensors.length!==153 || manifest.totals.packedByteLength!==147683778)
    throw Error('Unexpected packed network layout')
  return {manifest,stages}
}
