// One display-referred sRGB frame, via the local MIT OpenDLSS-NR WebGPU port.
// Import the untouched upstream source tree adjacent to this module. All model
// requests go to the same-origin, server-validated manifest and stage URLs.
import { Network } from './upstream/src/network.js';
import { Model } from './upstream/src/model.js';
import { requestDevice } from './upstream/src/gpu.js';
import { geometryFromValid } from './upstream/src/geometry.js';
import { PARAMS_STRIDE } from './upstream/src/passes.js';
import { requireWorkgroupStorage, WINDOW_THREADS } from './upstream/src/window/index.js';
import { normalizeNrSettings, NR_STYLE_WGSL } from './upstream/demo/src/backend/nr-settings.js';

const weights='/nr/weights';
const now=()=>performance.now();
let session=null, running=false, pendingDisposal=null, cachedFrame=null;

// nr_publish works in display code space. Input is already sRGB, so the
// demo's *second* ACES transfer for a linear HDR viewer would be incorrect.
// truncate_half accepts [0,1] here. Normal half values have 10 fraction
// bits, and the subnormal grid has a constant spacing of 2^-24.
const publishShader=NR_STYLE_WGSL+String.raw`
fn truncate_half(v: f32) -> f32 {
  if (v < 0.00006103515625) { return floor(v * 16777216.0) / 16777216.0; }
  return bitcast<f32>(bitcast<u32>(v) & 0xffffe000u);
}
struct Still {
  width: u32, height: u32, pitch: u32, style: f32, tone: f32, intensity: f32,
};
@group(0) @binding(0) var<uniform> cfg: Still;
@group(0) @binding(1) var<storage,read> display_codes: array<vec4<f32>>;
@group(0) @binding(2) var<storage,read> nr_head: array<vec4<f32>>;
@group(0) @binding(5) var<storage,read_write> published: array<vec2<u32>>;

@compute @workgroup_size(8,8)
fn publish_srgb(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= cfg.width || id.y >= cfg.height) { return; }
  let p = id.y * cfg.width + id.x;
  let h = nr_head[id.y * cfg.pitch + id.x];
  let rgb = nr_publish(display_codes[p].rgb, h.rgb, cfg.intensity, cfg.style, cfg.tone);
  let code = vec3<u32>(clamp(floor(rgb*255.0+vec3<f32>(0.5)),vec3<f32>(0.0),vec3<f32>(255.0)));
  let rgba = code.r | (code.g << 8u) | (code.b << 16u) | 0xff000000u;
  // Read back one magnitude per pixel along with RGBA. A zeroed or invalid
  // network must never be mistaken for a successful enhancement.
  let peak = max(abs(h.r),max(abs(h.g),abs(h.b)));
  let valid = all((bitcast<vec4<u32>>(h) & vec4<u32>(0x7f800000u)) != vec4<u32>(0x7f800000u));
  published[p] = vec2<u32>(rgba,select(0x7fc00000u, bitcast<u32>(peak),valid));
}
`;

function inputFrame(source) {
  const w=source?.width, h=source?.height;
  if (!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1)
    throw Error('NR needs a nonempty canvas.');
  const reuse=cachedFrame?.canvas.width===w && cachedFrame.canvas.height===h && cachedFrame.canvas!==source;
  const geometry=reuse?cachedFrame.geometry:geometryFromValid(w,h);
  if (geometry.fullWidth>=2*w || geometry.fullHeight>=2*h)
    throw Error('The source is too small for the upstream mirrored field. Use at least 161 pixels on each axis.');
  // Snapshot synchronously, before any model download or shader compilation.
  const canvas=reuse?cachedFrame.canvas:document.createElement('canvas');
  if (!reuse) { canvas.width=w; canvas.height=h; }
  const ctx=reuse?cachedFrame.ctx:canvas.getContext('2d',{colorSpace:'srgb',willReadFrequently:true});
  if (!ctx) throw Error('Could not allocate the NR output canvas.');
  ctx.save();
  ctx.resetTransform();
  ctx.globalCompositeOperation='copy';
  ctx.drawImage(source,0,0);
  ctx.restore();
  const image=ctx.getImageData(0,0,w,h,{colorSpace:'srgb'});
  const a=image.data, proxy=reuse?cachedFrame.proxy:new Float32Array(a.length);
  for (let i=0;i<a.length;i+=4) {
    if (a[i+3]!==255) throw Error('NR needs an opaque canvas. Include the scene background before capture.');
    proxy[i]=a[i]/255; proxy[i+1]=a[i+1]/255; proxy[i+2]=a[i+2]/255; proxy[i+3]=1;
  }
  cachedFrame={geometry,canvas,ctx,proxy};
  return {...cachedFrame,image};
}

function checkLimits(device,g) {
  requireWorkgroupStorage(device);
  const l=device.limits;
  if (!device.features.has('shader-f16')) throw Error('OpenDLSS-NR window attention requires WebGPU shader-f16.');
  if (Math.min(l.maxComputeInvocationsPerWorkgroup,l.maxComputeWorkgroupSizeX)<WINDOW_THREADS)
    throw Error('OpenDLSS-NR window attention requires '+WINDOW_THREADS+' threads per workgroup.');
  if (l.maxStorageBuffersPerShaderStage<8) throw Error('OpenDLSS-NR needs 8 storage bindings.');
  if (g.fullRows*192>Math.min(l.maxStorageBufferBindingSize,l.maxBufferSize) ||
      g.paddedVitTokens*8+144>l.maxComputeWorkgroupStorageSize)
    throw Error('This image exceeds the GPU tensor limits. Use a smaller canvas.');
}

function destroyGraph(s) {
  if (!s.net) return;
  s.io?.staging?.destroy();
  s.io=null;
  s.net.recorder.paramsBuffer.destroy();
  s.net.destroy();
  s.net=null;
}

function discard(s) {
  if (!s) return;
  if (session===s) session=null;
  try { destroyGraph(s); s.model?.destroy(); }
  finally { s.device.destroy(); }
}

/** Idempotent. Wait for an in-flight GPU readback before releasing anything. */
export function disposeNR() {
  if (running) {
    if (!pendingDisposal) {
      const request={};
      request.promise=new Promise(resolve=>{request.resolve=resolve;});
      pendingDisposal=request;
    }
    return pendingDisposal.promise;
  }
  cachedFrame=null;
  discard(session);
  return Promise.resolve();
}

async function checked(s,task) {
  const {device}=s;
  for (const kind of ['internal','out-of-memory','validation']) device.pushErrorScope(kind);
  let result, failure;
  try { result=await task(); } catch (err) { failure=err; }
  for (let i=0;i<3;i++) {
    try {
      const error=await device.popErrorScope();
      if (error) failure??=Error(error.message||error.constructor.name);
    } catch (err) { failure??=err; }
  }
  if (failure||s.failure) throw failure||s.failure;
  return result;
}

function parameters(g,settings) {
  // Upstream shaders/preprocess.wgsl. Its history lanes are the current
  // frame on reset. No velocity texture, history buffer or frame chaining.
  const {validWidth:w,validHeight:h,fullWidth:pw,fullHeight:ph}=g;
  const input=new Uint32Array([pw,ph,w,h,w,h,0,0,0,0,0,0]);
  new Float32Array(input.buffer).set([settings.autoMask?1:-1,settings.localTone,
      settings.localStructure,settings.skinStructure,settings.style],7);
  const output=new Uint32Array([w,h,pw,0,0,0]);
  new Float32Array(output.buffer).set([settings.style,settings.localTone,settings.intensity],3);
  return {input,output};
}

async function build(s,g,settings,report) {
  const {validWidth:width,validHeight:height}=g;
  if (s.net?.geometry.validWidth===width && s.net.geometry.validHeight===height) return true;
  destroyGraph(s);
  const params=parameters(g,settings);
  const grid=(w,h)=>[Math.ceil(w/8),Math.ceil(h/8)];
  const io={};
  s.net=await Network.create({
    device:s.device, model:s.model, weights, width,height, onProgress:report,
    before(net) {
      io.input=net.tensors.allocate('sRGB proxy',width*height,4,'f32');
      io.output=net.tensors.allocate('sRGB publication and peak',width*height,2,'f32');
      net.recorder.pass('preprocess',{1:io.input.buffer,5:net.features.buffer},
        params.input,grid(g.fullWidth,g.fullHeight),'current sRGB frame');
      io.pre=net.recorder.passes.at(-1).index;
    },
    after(net) {
      const name='publish_srgb';
      const pipeline=net.kernels.add('',publishShader,name,[name]).then(()=>net.kernels.pipeline(name));
      // Recorder.finish awaits every specialized pipeline in dispatch order.
      pipeline.catch(()=>{});
      net.recorder.specialized(pipeline,{kernel:name},
        {1:io.input.buffer,2:net.graph.head.buffer,5:io.output.buffer},
        params.output,grid(width,height),'display-referred NR output');
      io.post=net.recorder.passes.at(-1).index;
    },
  });
  s.io=io;
  io.staging=s.device.createBuffer({label:'NR frame readback',size:io.output.validBytes,
    usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
  const dispatch=s.net.recorder.passes.filter(p=>p.kind==='dispatch');
  const blockIds=new Set(),kernelCounts={};
  for (const p of dispatch) {
    const match=/^block (\d+)\b/.exec(p.label);
    if (match) blockIds.add(+match[1]);
    kernelCounts[p.entryPoint]=(kernelCounts[p.entryPoint]||0)+1;
  }
  if (s.model.blockCount!==71 || blockIds.size!==71 || !Array.from({length:71},(_,i)=>i).every(i=>blockIds.has(i)))
    throw Error('The recorded graph is incomplete. Expected every OpenDLSS-NR block from 0 to 70.');
  s.stats={
    blocks:blockIds.size,dispatches:dispatch.length,networkDispatches:dispatch.length-2,
    kernelCounts,kernels:Object.keys(kernelCounts).length,pipelines:new Set(dispatch.map(p=>p.pipeline)).size,
    specialized:dispatch.filter(p=>p.specialized).length,
    stages:s.model.stages.size,tensors:s.model.tensors.size,weightBytes:s.packedBytes,
    uploadedWeightBytes:s.model.bytesUploaded,activationBytes:s.net.tensors.total,
    paddedWidth:g.fullWidth,paddedHeight:g.fullHeight,vitTokens:g.vitTokens,
  };
  return false;
}

async function initialize(g,report) {
  if (session?.failure) discard(session);
  if (!session) {
    report('Requesting the high-performance WebGPU adapter');
    const {device,info}=await requestDevice();
    const s=session={device,info};
    device.lost.then(reason=>{
      s.failure=Error('NR GPU device lost. '+(reason.message||reason.reason));
      if (session===s && !running) discard(s);
    });
    device.addEventListener('uncapturederror',event=>{
      s.failure=Error(event.error.message||event.error.constructor.name);
    });
    checkLimits(device,g);
    report('Loading local OpenDLSS-NR weights');
    await checked(s,async()=>{
      s.model=await new Model(device).load(weights,(loaded,total)=>{
        s.packedBytes=loaded;
        report('Local weights '+(loaded/1048576).toFixed(1)+' / '+(total/1048576).toFixed(1)+' MiB');
      });
      if (!s.packedBytes || s.packedBytes!==s.model.bytesUploaded || s.model.blockCount!==71)
        throw Error('Invalid OpenDLSS-NR weight set.');
    });
  }
  checkLimits(session.device,g);
  return session;
}

function publish(frame,bytes) {
  const rgba=frame.image.data,words=new Uint32Array(bytes),peaks=new Float32Array(bytes);
  let changedPixels=0,peakResidual=0;
  for (let i=0,j=0;i<words.length;i+=2,j+=4) {
    const color=words[i],peak=peaks[i+1];
    if ((color>>>24)!==255 || !Number.isFinite(peak)) throw Error('The GPU produced an invalid NR output.');
    peakResidual=Math.max(peakResidual,peak);
    const r=color&255,g=(color>>>8)&255,b=(color>>>16)&255;
    if (rgba[j]!==r || rgba[j+1]!==g || rgba[j+2]!==b) changedPixels++;
    rgba[j]=r; rgba[j+1]=g; rgba[j+2]=b;
  }
  if (!(peakResidual>0)) throw Error('The NR head produced no nonzero RGB residual.');
  frame.ctx.putImageData(frame.image,0,0);
  return {changedPixels,peakResidual};
}

/** One independent frame. style 0 original, 1 cinematic, 2 natural.
 *  ms covers a prepared frame, totalMs includes first-load setup and capture.
 *  Retains one model, graph and result canvas. Draw or copy before another
 *  render. Await disposeNR() to release the device, including during startup.
 */
export async function renderNR(canvas,{onProgress,style=0,intensity=1}={}) {
  if (running) throw Error('An NR render is in progress.');
  const totalStart=now();
  const controls=normalizeNrSettings({style,intensity});
  const report=message=>onProgress?.(message);
  const frame=inputFrame(canvas),g=frame.geometry;
  running=true;
  try {
    const s=await initialize(g,report);
    const reused=await checked(s,()=>build(s,g,controls,report));
    const {device,net,io,info}=s;
    report('Running '+s.stats.blocks+' NR blocks · '+s.stats.dispatches+' GPU dispatches');
    const start=now();
    let networkMs;
    const evidence=await checked(s,async()=>{
      const params=parameters(g,controls);
      device.queue.writeBuffer(io.input.buffer,0,frame.proxy);
      device.queue.writeBuffer(net.recorder.paramsBuffer,io.pre*PARAMS_STRIDE,params.input);
      device.queue.writeBuffer(net.recorder.paramsBuffer,io.post*PARAMS_STRIDE,params.output);
      const at=now();
      await net.run();
      networkMs=now()-at;
      const encoder=device.createCommandEncoder({label:'NR readback'});
      encoder.copyBufferToBuffer(io.output.buffer,0,io.staging,0,io.output.validBytes);
      device.queue.submit([encoder.finish()]);
      await io.staging.mapAsync(GPUMapMode.READ);
      try { return publish(frame,io.staging.getMappedRange()); }
      finally { io.staging.unmap(); }
    });
    return {canvas:frame.canvas,width:g.validWidth,height:g.validHeight,
      ms:now()-start,totalMs:now()-totalStart,networkMs,setupMs:start-totalStart,
      device:info.description||[info.vendor,info.architecture].filter(Boolean).join(' ')||'WebGPU',
      style:controls.style,intensity:controls.intensity,reused,history:false,
      ...s.stats,...evidence};
  } catch (error) {
    discard(session);
    throw error;
  } finally {
    running=false;
    if (pendingDisposal) {
      const request=pendingDisposal;
      pendingDisposal=null;
      try { disposeNR(); } finally { request.resolve(); }
    }
  }
}
