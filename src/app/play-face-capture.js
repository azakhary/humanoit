import {FaceLandmarker} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import {modelBytes} from './package-install.js'
import {facialMapping,scoreMap,smoothScores} from './play-face-map.js'
import {h,div,span,row,select,toggle,button,info} from './ui.js'

export function playFaceCapture(){
  let model,stream,serial=0,active=false,busy=false,last=0,lastVideo=-1,lastGood=0,scores={},latest={},neutral={},device='',status='Camera off',rate=15,gain=1,smoothing=.45,swap=false,preview=true
  const video=h('video');video.muted=true;video.playsInline=true;video.autoplay=true
  video.style.cssText='width:100%;max-height:160px;object-fit:contain;transform:scaleX(-1);background:#111;border-radius:6px'
  const stopTracks=s=>s?.getTracks().forEach(t=>t.stop())
  function stop(message='Camera off'){
    ++serial;active=busy=false;stopTracks(stream);stream=null;video.pause();video.srcObject=null
    try{model?.close()}catch{}model=null;last=lastGood=0;lastVideo=-1;scores={};latest={};neutral={};status=message
  }
  async function start(allowed){
    stop();const token=serial;busy=true;status='Loading verified face model…'
    let pendingModel,pendingStream
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera access requires localhost or HTTPS and a supported browser.')
      const bytes=await modelBytes('face');if(token!==serial||!allowed())return
      pendingModel=await FaceLandmarker.createFromOptions({wasmLoaderPath,wasmBinaryPath},{baseOptions:{modelAssetBuffer:bytes,delegate:'CPU'},runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5})
      if(token!==serial||!allowed())return
      status='Waiting for camera permission…'
      pendingStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:30},...(device?{deviceId:{exact:device}}:{})}})
      if(token!==serial||!allowed())return
      model=pendingModel;pendingModel=null;stream=pendingStream;pendingStream=null;video.srcObject=stream
      await video.play();if(token!==serial||!allowed())return
      active=true;status='Looking for your face…';for(const t of stream.getVideoTracks())t.onended=()=>{if(token===serial)stop('Camera disconnected')}
    }catch(e){if(token===serial)stop('Camera unavailable: '+(e.message||e))}
    finally{try{pendingModel?.close()}catch{}stopTracks(pendingStream);if(token===serial){busy=false;if(!allowed())stop()}}
  }
  function update(now){
    if(!active||!model)return
    if(lastGood&&now-lastGood>400){scores=smoothScores(scores,{},.08,smoothing);status='Face not visible — relaxing to authored expression'}
    if(video.readyState<2||video.currentTime===lastVideo||last&&now-last<1000/rate)return
    const dt=last?(now-last)/1000:1/rate;last=now;lastVideo=video.currentTime
    try{
      const result=model.detectForVideo(video,now),cats=result.faceBlendshapes?.[0]?.categories
      if(cats?.length){latest=scoreMap(cats);scores=smoothScores(scores,latest,dt,smoothing);lastGood=now;status='Live face · '+Math.round(rate)+' Hz cap'}
      else{latest={};scores=smoothScores(scores,{},dt,smoothing);status=result.faceLandmarks?.length?'Face detected, but model returned no expression scores. Check the installed face package.':'Face not visible — relaxing to authored expression'}
      result.close?.()
    }catch(e){stop('Face tracking stopped: '+(e.message||e))}
  }
  function bind(rig,base){
    const mapping=facialMapping(rig.head?.rawControls??[])
    const reference=base?.slice();return raw=>{
      if(!reference||raw.length!==reference.length)return raw
      return mapping.apply(raw,reference,active?scores:{},neutral,gain,swap)
    }
  }
  function panel({allowed,changed}){
    const area=div('pad stack',h('h3','','Live face capture')),state=span('hint'),devices=h('select'),refreshDevices=button('Refresh cameras',async()=>{
      try{const list=await navigator.mediaDevices.enumerateDevices();devices.replaceChildren(new Option('System default',''));let i=0;for(const d of list)if(d.kind==='videoinput'&&d.deviceId)devices.add(new Option(d.label||'Camera '+(++i),d.deviceId));devices.value=device;if(devices.selectedIndex<0){device='';devices.value=''}}catch(e){status='Cannot list cameras: '+e.message;refresh()}
    },'','secondary fill')
    devices.setAttribute('aria-label','Capture camera');devices.add(new Option('System default',''));if(device)devices.add(new Option('Previously selected camera',device));devices.value=device
    devices.onchange=()=>{device=devices.value}
    const begin=button('Start face camera',async()=>{if(!allowed())return;const pending=start(allowed);refresh();await pending;if(allowed())changed();refresh();if(active)refreshDevices.click()},'','primary fill')
    const end=button('Stop camera',()=>{stop();if(allowed())changed();refresh()},'','secondary fill')
    const calibrate=button('Calibrate neutral face',()=>{if(!lastGood||performance.now()-lastGood>400)return;neutral={...latest};scores={...latest};status='Neutral calibrated';refresh()},'','secondary fill')
    const reset=button('Reset calibration',()=>{neutral={};refresh()},'','secondary fill')
    const slider=(label,value,min,max,step,change)=>{const input=h('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=value;input.setAttribute('aria-label',label);const text=span('hint',String(value));input.oninput=()=>{text.textContent=input.value;change(+input.value)};return div('stack',row(label,text),input)}
    area.append(row('Camera',devices),refreshDevices,div('split',begin,end),state,video,div('split',calibrate,reset),row('Tracking cap',select('Face tracking rate',[[5,'5 Hz'],[10,'10 Hz'],[15,'15 Hz'],[20,'20 Hz']],rate,v=>{rate=+v})),slider('Expression strength',Math.round(gain*100),25,175,5,v=>gain=v/100),slider('Smoothing',Math.round(smoothing*100),0,100,5,v=>smoothing=v/100),toggle('Swap left / right',swap,v=>swap=v),toggle('Show camera preview',preview,v=>{preview=v;refresh()}),info('Face only. Use WASD to approach the mirror, then start the camera while Play is running. Phone must appear as a Windows webcam. No audio, recording or camera upload. Stop or Pause releases the camera.'))
    function refresh(){state.textContent=allowed()?status:'Start Play to enable face capture.';begin.disabled=!allowed()||active||busy;end.disabled=!active&&!busy;devices.disabled=active||busy;calibrate.disabled=!active||!lastGood||performance.now()-lastGood>400;reset.disabled=!active;video.hidden=!active||!preview}
    refresh();return {area,refresh}
  }
  return {get active(){return active},get busy(){return busy},update,stop,bind,panel}
}
