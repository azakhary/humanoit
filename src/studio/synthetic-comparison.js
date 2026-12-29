// The synthetic treatment is only a deterministic pixel comparison.
// A new viewport revision invalidates every pending result.
export function frameGate(){
  let revision=0,closed=false
  return {
    invalidate:()=>++revision,
    begin:()=>{closed=false;return ++revision},
    current:id=>!closed&&id===revision,
    close:()=>{closed=true;++revision}
  }
}

export function syntheticPixels(bytes,intensity=.65){
  const out=new Uint8ClampedArray(bytes)
  for(let i=0;i<out.length;i+=4){
    out[i]=Math.round(out[i]*(1-.12*intensity)+20*intensity)
    out[i+1]=Math.round(out[i+1]*(1-.08*intensity)+10*intensity)
  }
  return out
}

export function mountSyntheticComparison(host,source){
  const holder=document.createElement('aside')
  holder.dataset.syntheticComparison=''
  holder.style.cssText='position:absolute;bottom:14px;right:15px;z-index:20;pointer-events:auto'
  host.append(holder)
  const root=holder.attachShadow({mode:'open'})
  root.innerHTML=`<style>
    :host{font:500 12px/1.4 system-ui;color:#fdf2df;letter-spacing:.01em}
    button{font:inherit;color:inherit;border:1px solid #645047;background:#312824;border-radius:6px;padding:6px 10px;cursor:pointer}
    button:hover{background:#59423a}button:disabled{opacity:.55;cursor:default}
    button:focus-visible,input:focus-visible{outline:2px solid #ffb585}
    #panel{position:absolute;bottom:36px;right:0;width:min(290px,72vw);padding:12px;border:1px solid #655049;border-radius:10px;background:#211d1cf7}
    p{margin:6px 0 9px;color:#ccbcb2}label{display:flex;align-items:center;gap:7px;margin:9px 0}
    input[type=range]{flex:1;min-width:50px;accent-color:#f0ac8a}output{display:block;margin-top:8px;color:#f5c79f;overflow-wrap:anywhere}
    #splitRow{position:absolute;right:100%;bottom:0;white-space:nowrap;background:#211d1ce8;border-radius:6px;padding:4px 10px;margin:0}
    #splitRow input{width:100px}[hidden]{display:none!important}
  </style>
  <section id="panel" hidden aria-label="Synthetic comparison controls">
    <strong>Synthetic comparison</strong><p>Deterministic color treatment of the current viewport only. Project and export are unchanged.</p>
    <label>Strength <input id="strength" aria-label="Comparison strength" type="range" min="0" max="100" value="65"></label>
    <label><input id="follow" type="checkbox" checked>Follow settled viewport changes</label>
    <button id="run">Compare</button> <button id="reset">Original</button>
    <button id="hide">Minimize</button><output id="report" aria-live="polite">Ready</output>
  </section>
  <label id="splitRow" hidden>Original <input id="split" aria-label="Original and comparison split" type="range" min="0" max="100" value="50"> Treated</label>
  <button id="open" aria-expanded="false">Synthetic comparison</button>`
  const $=name=>root.getElementById(name),gate=frameGate(),events=new AbortController()
  const listen=(target,name,handler,options={})=>target.addEventListener(name,handler,{...options,signal:events.signal})
  let overlay=null,enabled=false,disposed=false,timer=0,pending=0
  const message=value=>{$('report').textContent=value}
  const split=()=>{if(overlay)overlay.style.clipPath='inset(0 0 0 '+$('split').value+'%)'}
  function removeOverlay(){
    if(overlay){overlay.remove();overlay.width=overlay.height=0;overlay=null}
    $('splitRow').hidden=true
  }
  function clearPending(){
    clearTimeout(timer);timer=0
    if(pending)cancelAnimationFrame(pending)
    pending=0;$('run').disabled=false
  }
  function queue(){
    clearTimeout(timer);timer=0
    if(enabled&&!disposed&&$('follow').checked&&!document.hidden)timer=setTimeout(()=>{timer=0;draw()},160)
  }
  function invalidate(){
    if(disposed||!enabled)return
    gate.invalidate();clearPending();removeOverlay()
    message('Viewport changed. Waiting for a fresh comparison.')
    queue()
  }
  function stop(){
    enabled=false;gate.close();clearPending();removeOverlay()
    $('follow').checked=false;message('Original viewport')
  }
  function menu(show){$('panel').hidden=!show;$('open').setAttribute('aria-expanded',String(show))}
  function draw(){
    if(disposed||!enabled||document.hidden||!source.isConnected)return
    clearPending();removeOverlay()
    const id=gate.begin()
    $('run').disabled=true;message('Preparing comparison…')
    pending=requestAnimationFrame(()=>{
      pending=0
      if(!gate.current(id)||disposed||!enabled||document.hidden||!source.isConnected){$('run').disabled=false;return}
      let out
      try{
        if(source.width<1||source.height<1)throw Error('Wait for the viewport to finish loading.')
        // Keep the display-only work bounded even on very large monitors.
        const factor=Math.min(1,2048/Math.max(source.width,source.height),Math.sqrt(2e6/(source.width*source.height)))
        out=document.createElement('canvas')
        out.width=Math.max(1,Math.round(source.width*factor));out.height=Math.max(1,Math.round(source.height*factor))
        const context=out.getContext('2d',{willReadFrequently:true})
        if(!context)throw Error('Comparison canvas is unavailable.')
        context.drawImage(source,0,0,out.width,out.height)
        const pixels=context.getImageData(0,0,out.width,out.height)
        pixels.data.set(syntheticPixels(pixels.data,Number($('strength').value)/100))
        context.putImageData(pixels,0,0)
        if(!gate.current(id)||!enabled||disposed)return
        const rect=source.getBoundingClientRect(),box=host.getBoundingClientRect()
        out.dataset.syntheticFrame=''
        out.setAttribute('aria-label','Synthetic comparison result')
        out.style.cssText='position:absolute;inset:auto;z-index:5;pointer-events:none;left:'+(rect.x-box.x)+'px;top:'+(rect.y-box.y)+'px;width:'+rect.width+'px;height:'+rect.height+'px;display:block'
        host.append(out);overlay=out;split();$('splitRow').hidden=false
        message('Comparison '+out.width+' × '+out.height+' · synthetic treatment')
      }catch(error){
        enabled=false;gate.close();removeOverlay();message(error.message||'Comparison unavailable.')
      }finally{
        if(out&&out!==overlay)out.width=out.height=0
        $('run').disabled=false
      }
    })
  }
  listen($('open'),'click',()=>menu($('panel').hidden))
  listen($('hide'),'click',()=>menu(false))
  listen($('split'),'input',split)
  listen($('strength'),'change',()=>{if(enabled)draw()})
  listen($('run'),'click',()=>{enabled=true;draw()})
  listen($('reset'),'click',stop)
  listen($('follow'),'change',()=>{if($('follow').checked){enabled=true;draw()}else{clearTimeout(timer);timer=0}})
  listen(host,'pointerdown',event=>{if(!event.composedPath().includes(holder))invalidate()},{capture:true})
  listen(host,'wheel',event=>{if(!event.composedPath().includes(holder))invalidate()},{passive:true,capture:true})
  listen(document,'input',event=>{if(!event.composedPath().includes(holder))invalidate()},{capture:true})
  listen(document,'click',event=>{if(!event.composedPath().includes(holder)&&!host.contains(event.target))invalidate()},{capture:true})
  listen(document,'keydown',event=>{if(event.key==='Escape'&&(!$('panel').hidden||overlay)){stop();menu(false)}})
  listen(window,'resize',invalidate)
  listen(window,'pagehide',stop)
  listen(document,'visibilitychange',()=>{if(document.hidden)invalidate();else queue()})
  return {invalidate,stop,dispose(){
    if(disposed)return
    stop();disposed=true;events.abort();holder.remove()
  }}
}
