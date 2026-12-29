import {frameGate,syntheticFrame} from './frame-gate.js'
const synthetic=new URL(import.meta.url).searchParams.has('synthetic')
// Only the WebGL scene is sampled. No editor chrome or files enter the network.
// Add the network's RGB residual at viewport resolution. Upscale both
// low-resolution frames with identical filtering so the lean path keeps
// changes to light and shape without softening the original surface.
function resolveDetails(network,proxy,native){
 const w=native.width,h=native.height
 if(w===proxy.width&&h===proxy.height)return network
 const tmp=document.createElement('canvas');tmp.width=w;tmp.height=h
 const c=tmp.getContext('2d',{alpha:false,willReadFrequently:true})
 c.imageSmoothingQuality='high'
 const pixels=source=>{c.drawImage(source,0,0,w,h);return c.getImageData(0,0,w,h).data}
 const old=pixels(proxy),nu=pixels(network)
 const d=native.getContext('2d'),a=d.getImageData(0,0,w,h),b=a.data
 for(let i=0;i<b.length;i+=4){
   for(let k=i;k<i+3;k++)b[k]+=nu[k]-old[k]
 }
 d.putImageData(a,0,0);tmp.width=tmp.height=0
 return native
}
const hostReady=new MutationObserver(()=>attach())
let placed=false
function attach(){
 const view=document.getElementById('view')
 if(!view||placed)return
 placed=true;hostReady.disconnect()
 const holder=document.createElement('aside')
 holder.style.cssText='position:absolute;bottom:14px;right:15px;z-index:20;pointer-events:auto'
 view.append(holder)
 const doc=holder.attachShadow({mode:'open'})
 doc.innerHTML='<style>'+
 ':host{color:#fdf2df;font:500 12px/1.4 Segoe UI,system-ui;letter-spacing:.01em}button,select{appearance:none;cursor:pointer;border-radius:6px;padding:6px 10px;font:inherit;color:inherit;border:1px solid #645047;background:#312824}button:hover,select:hover{background:#59423a;border-color:#ce9577}button:disabled{opacity:.55;cursor:default}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #ffb585}#start{box-shadow:0 2px 12px #180b0855}#start b{color:#ffac83;font-size:13px}#pop{width:min(326px,72vw);position:absolute;bottom:36px;right:0;border-radius:10px;background:#211d1cf7;border:1px solid #655049;box-shadow:0 8px 34px #07060878;padding:14px}#run{color:#20110c;background:#f1ad8b;border-color:#ffbf9f;font-weight:650}strong{font-size:13px}p{font-size:11px;color:#ccbcb2;margin:6px 0 9px}label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:9px 0}input{accent-color:#f0ac8a;vertical-align:middle}input[type=range]{height:4px;flex:1}output{display:block;max-height:66px;overflow:auto;font-size:11px;line-height:1.45;color:#f5c79f;margin-top:10px;overflow-wrap:anywhere}.row{display:flex;align-items:center;justify-content:space-between;gap:6px}#compare{position:absolute;bottom:0;right:132px;white-space:nowrap;display:flex;align-items:center;gap:8px;padding:8px 11px;background:#211d1ce8;border-radius:6px;font-size:11px}#compare input{width:108px}#compare[hidden],[hidden]{display:none!important}</style>'+
 '<div id="pop" hidden><div class="row"><strong>OpenDLSS-NR · 3</strong><span>WebGPU</span></div><p>Compare the current viewport locally. Your project and export stay unchanged.</p>'+
 '<div class="row"><select id="style" aria-label="NR treatment"><option value="2">Natural</option><option value="1">Cinematic</option><option value="0">Neutral</option></select><select id="size" aria-label="NR image size"><option value="480">480 px</option><option value="720">720 px</option><option value="960">960 px</option></select></div>'+
 '<label>Strength <input id="amount" aria-label="Neural strength" type="range" min="10" max="100" step="5" value="65"><span id="level">65%</span></label>'+
 '<label style="justify-content:start"><input type="checkbox" id="auto" checked>Follow viewport changes</label><label style="justify-content:start"><input type="checkbox" checked id="detail">Preserve native fabric and hair detail</label>'+
 '<div class="row"><button id="run">Render NR</button><button id="reset">Original</button><button id="hide">Minimize</button></div><output aria-live="polite" id="report">Ready · each pass uses the local signed model</output></div>'+
 '<div id="compare" hidden>Original <input type="range" value="50" aria-label="Original and neural split" id="split" min="0" max="100"> NR</div><button id="start" aria-expanded="false"><b>◈</b> DLSS 5 NR</button>'
 const $=name=>doc.getElementById(name)
 if(synthetic){$('start').textContent='Synthetic comparison';$('pop').querySelector('strong').textContent='Synthetic comparison';$('run').textContent='Compare';$('report').textContent='No model, weights or neural inference.'; $('style').disabled=true}
 let eviction
 function releaseLater(){clearTimeout(eviction);eviction=setTimeout(()=>{if(!running&&(!$('auto').checked||document.hidden))engine?.disposeNR?.()},document.hidden?800:30000)}
 const msg=v=>{$('report').textContent=String(v).slice(0,300)}
 const gate=frameGate()
 let overlay=null,running=false,frameCount=0,timer,engine,dirty=false,last=0,enabled=false
 const canvas=()=>view.querySelector('canvas:not([data-nr])')
 const split=()=>{if(overlay)overlay.style.clipPath='inset(0 0 0 '+$('split').value+'%)'}
 function hideImage(keepControl=false){overlay?.remove();overlay=null;$('compare').hidden=!keepControl;$('split').disabled=keepControl}
 function stop(){
  enabled=false;gate.close();hideImage();clearTimeout(eviction);clearTimeout(timer);timer=undefined;dirty=false
  if(!running)engine?.disposeNR?.()
  $('auto').checked=false;msg('Original viewport · model released')
 }
 function menu(show){$('pop').hidden=!show;$('start').setAttribute('aria-expanded',String(show))}
 $('start').onclick=()=>menu($('pop').hidden)
 $('hide').onclick=()=>menu(false)
 $('split').oninput=split
 $('amount').oninput=()=>{$('level').textContent=$('amount').value+'%'}
 for(const k of ['size','amount','style','detail'])$(k).onchange=()=>{if(overlay)draw()}
 $('reset').onclick=stop
 $('run').onclick=()=>{enabled=true;draw()}
 $('auto').onchange=()=>{if($('auto').checked){enabled=true;draw()}else {clearTimeout(timer);timer=undefined}}
 const queue=(duration=360)=>{clearTimeout(timer);if(enabled&&$('auto').checked&&!document.hidden)timer=setTimeout(()=>{timer=undefined;draw()},duration)}
 // Never keep a stale result over a camera drag, a file change or a new pose.
 function invalidate(){
  gate.invalidate();hideImage(frameCount>0);dirty=true
  queue()
 }
 view.addEventListener('pointerdown',e=>{if(!e.composedPath().includes(holder))invalidate()},true)
 view.addEventListener('wheel',e=>{if(!e.composedPath().includes(holder))invalidate()},{passive:true,capture:true})
 document.addEventListener('input',e=>{if(!e.composedPath().includes(holder))invalidate()},true)
 document.addEventListener('click',e=>{if(!e.composedPath().includes(holder)&&!view.contains(e.target))invalidate()},true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(!doc.getElementById('pop').hidden||overlay)){stop();menu(false)}})
 window.addEventListener('resize',invalidate)
 window.addEventListener('pagehide',stop)
 document.addEventListener('visibilitychange',()=>{if(document.hidden){gate.invalidate();hideImage(frameCount>0);releaseLater()}else if($('auto').checked)queue(250)})
 view.addEventListener('humanoit-frame',()=>{
  gate.invalidate()
  if(overlay)hideImage(frameCount>0)
  if(!enabled||!$('auto').checked)return
  dirty=true
  if(!running&&timer===undefined)queue(160)
 })
 async function draw(){
  if(running||!view.isConnected||document.hidden&&$('auto').checked)return
  const src=canvas()
  if(!src||src.width<50||src.height<50){msg('Wait for the project to finish loading');return}
  clearTimeout(eviction);running=true;dirty=false;$('run').disabled=true;last=performance.now();const id=gate.begin()
  try{
   const size=Number($('size').value),scale=Math.min(1,size/Math.min(src.width,src.height),size*1.82/Math.max(src.width,src.height))
   const f=document.createElement('canvas')
   f.width=Math.max(2,Math.round(src.width*scale/2)*2);f.height=Math.max(2,Math.round(src.height*scale/2)*2)
   const native=document.createElement('canvas')
   native.width=src.width;native.height=src.height
   const original=native.getContext('2d',{alpha:false,willReadFrequently:true})
   original.fillStyle='#211d20';original.fillRect(0,0,native.width,native.height);original.drawImage(src,0,0)
   const px=f.getContext('2d',{alpha:false,willReadFrequently:true})
   px.fillStyle='#211d20';px.fillRect(0,0,f.width,f.height);px.imageSmoothingQuality='high';px.drawImage(native,0,0,f.width,f.height)
   msg(synthetic?'Starting synthetic comparison.':'Starting WebGPU.');if(!synthetic)engine??=await import('./engine.js')
   if(!gate.current(id)||!enabled)return
   const result=await (synthetic?syntheticFrame:engine.renderNR)(f,{style:Number($('style').value),intensity:Number($('amount').value)/100,onProgress:t=>{if(gate.current(id))msg(t)}})
   if(!gate.current(id)||src!==canvas()||!enabled)return
   if(!result?.canvas||!result.canvas.width)throw Error('Missing processed frame')
   const out=$('detail').checked?resolveDetails(result.canvas,f,native):result.canvas,rect=src.getBoundingClientRect(),box=view.getBoundingClientRect()
   hideImage();overlay=out;$('split').disabled=false;out.dataset.nr='1';out.setAttribute('aria-label','Neural rendering comparison')
   out.style.cssText='position:absolute;z-index:5;pointer-events:none;left:'+(rect.x-box.x)+'px;top:'+(rect.y-box.y)+'px;width:'+rect.width+'px;height:'+rect.height+'px;display:block;'
   view.append(out);split();$('compare').hidden=false
   const ms=Math.round(performance.now()-last)
   const details='Blocks '+result.blocks+' · Dispatches '+result.dispatches+' · Tensors '+result.tensors+' · Changed pixels '+result.changedPixels+' · '+(result.reused?'Warm':'Cold')+' · '+result.device+' · '+(out===native?'Native detail':'Direct')+' · '+Math.round(performance.now()-last)+' ms total'
   msg('Pass '+(++frameCount)+' · '+result.width+' × '+result.height+' · '+Math.round(result.ms??ms)+' ms · '+details)
  }catch(err){if(!gate.current(id))return;$('auto').checked=false;hideImage();msg('NR stopped · '+err.message);engine?.disposeNR?.()}
  finally{running=false;releaseLater();$('run').disabled=false;gate.finish(id,()=>engine?.disposeNR?.());if(!gate.current(id)&&enabled&&!$('auto').checked)engine?.disposeNR?.();if(dirty)queue(175)}
 }
}
hostReady.observe(document.documentElement,{childList:true,subtree:true});attach()
