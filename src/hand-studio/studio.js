import {listHands,saveHands} from '../platform/hand-library.js'
import {handFields} from '../extremities/hand-detail.js'
import {fields,newProfile,parseProfile,profileKey,readProfile,swatches,updateProfile} from './profile.js'
import {poseEditor} from './pose.js'
import './studio.css'

export async function mountStudio(container,{viewer,poses,returnTo,brand,editPose=false}){
  container.className='hand-studio'
  container.innerHTML=`
    <header><span class="hs-brand"></span><span class="hs-edition">Hand studio</span><a class="hs-back"></a></header>
    <div class="hs-layout">
      <section class="hs-preview" aria-label="Hand preview">
        <canvas tabindex="0" aria-label="3D hand. Drag to rotate, or use the arrow keys. Home resets the view."></canvas>
        <span class="hs-loading" role="status">Preparing the hand…</span>
        <div class="hs-pose" role="group" aria-label="Preview pose"></div>
        <button class="hs-original" type="button" aria-pressed="false">Original</button>
        <button class="hs-reset-view" type="button">Reset view</button>
        <span class="hs-hint">Drag to rotate</span>
      </section>
      <section class="hs-panel" aria-labelledby="hs-heading">
        <div class="hs-scroll">
          <h1 id="hs-heading">Your hands</h1>
          <p>Try a tone, then fine-tune it in the light.</p>
          <div class="hs-swatches" role="group" aria-label="Skin tone"></div>
          <div class="hs-controls" data-skin></div>
          <details><summary>Presets &amp; files</summary>
            <p>Use a Humanoit hand preset. Preview changes affect skin only. Shape and pose data stay in the file.</p>
            <label>My presets<select class="hs-library"><option value="">Choose a preset</option></select></label>
            <div class="hs-pair"><input class="hs-name" type="text" maxlength="64" aria-label="Preset name" placeholder="Preset name"><button class="hs-save">Save preset</button></div>
            <div class="hs-pair"><button class="hs-import">Import JSON</button><button class="hs-export">Export JSON</button></div>
            <input type="file" hidden accept=".json,application/json">
          </details>
          <div class="hs-result" role="status"></div>
        </div>
        <div class="hs-footer"><button class="hs-reset">Reset</button><button class="hs-apply">Apply to fitting</button></div>
      </section>
    </div>`
  const $=s=>container.querySelector(s)
  $('.hs-brand').textContent=brand
  const back=$('.hs-back'),apply=$('.hs-apply'),result=$('.hs-result'),canvas=$('canvas')
  if(import.meta.env.MODE==='hands')back.remove()
  else{
    back.href=returnTo||'./'
    back.textContent=returnTo?'Back to fitting':'Editor'
  }
  if(!returnTo)apply.textContent='Save as default'
  const original=readProfile(),compare=$('.hs-original')
  function initialPose(preset){
    if(editPose&&!Object.keys(preset.right.digits).length)editor.setPose(preset,0)
    return preset
  }
  let profile=structuredClone(original),pose=0,yaw=0,pitch=0,render,frame=0
  function showOriginal(value){
    compare.setAttribute('aria-pressed',String(value))
    compare.textContent=value?'Show edit':'Original'
    draw()
  }
  compare.onclick=()=>showOriginal(compare.getAttribute('aria-pressed')!=='true')
  function draw(){
    if(!render||frame)return
    frame=requestAnimationFrame(()=>{
      frame=0
      render?.(compare.getAttribute('aria-pressed')==='true'?original:profile,pose,yaw,pitch)
    })
  }
  function refresh(){
    const {left,right}=profile
    for(const input of container.querySelectorAll('.hs-controls[data-skin] input[type=range]')){
      const key=input.name
      const a=left.detail?.[key]??0,b=right.detail?.[key]??0
      input.value=b
      input.nextElementSibling.value=a===b?Math.round(b):'Mixed'
    }
    tones.forEach(({button,settings})=>{
      const matches=[left,right].every(side=>Object.entries(settings).every(([k,v])=>(side.detail?.[k]??0)===v))
      button.setAttribute('aria-pressed',String(matches))
    })
    if(editPose){
      editor.refresh(profile)
      poseButtons.forEach((button,i)=>button.setAttribute('aria-pressed',String(editor.matches(profile,i))))
    }
    result.textContent=''
    showOriginal(false)
  }
  const tones=swatches.map(([name,lightness,saturation,cool],i)=>{
    const settings={lightness,saturation,cool}
    const button=document.createElement('button')
    button.setAttribute('aria-label',name);button.title=name
    button.style.setProperty('--tone',['#e9bc9f','#d7a18a','#ca8865','#b57760','#8d5946','#694033'][i])
    button.onclick=()=>{updateProfile(profile,settings);refresh()}
    $('.hs-swatches').append(button)
    return {button,settings}
  })
  const labels={lightness:'Lightness',cool:'Cool undertone',saturation:'Saturation',roughness:'Roughness'}
  for(const key of fields){
    const {min,max,step}=handFields.find(c=>c.id===key)
    const label=document.createElement('label'),input=document.createElement('input'),output=document.createElement('output')
    Object.assign(input,{type:'range',min,max,step,name:key})
    input.setAttribute('aria-label',labels[key])
    input.oninput=()=>{updateProfile(profile,{[key]:input.valueAsNumber});refresh()}
    label.append(labels[key],input,output);$('.hs-controls').append(label)
  }
  const poseButtons=poses.map((name,i)=>{
    const button=document.createElement('button')
    button.textContent=name;button.setAttribute('aria-pressed',String(i===0))
    button.onclick=()=>{
      pose=i;poseButtons.forEach((el,j)=>el.setAttribute('aria-pressed',String(j===i)))
      if(editPose){
        editor.setPose(profile,i)
        refresh()
      }else resetView()
    }
    $('.hs-pose').append(button);return button
  })
  const editor=editPose?poseEditor($('.hs-controls'),()=>profile,refresh):null
  if(editPose){
    initialPose(original)
    profile=structuredClone(original)
    $('.hs-panel h1').textContent='Hand study'
    $('.hs-panel p').textContent='Shape the right hand, then save both sides as a preset.'
    $('details p').textContent='Import or save a Humanoit hand preset. Skin edits apply to both hands. Finger controls edit only the right hand.'
  }
  function rotate(x,y){yaw+=x;pitch=Math.min(1,Math.max(-1,pitch+y));draw()}
  function resetView(){yaw=pitch=0;draw()}
  let drag
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    canvas.setPointerCapture(e.pointerId);drag=e
  }
  canvas.onpointermove=e=>{
    if(drag?.pointerId!==e.pointerId)return
    rotate((e.clientX-drag.clientX)/125,(e.clientY-drag.clientY)/175);drag=e
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onkeydown=e=>{
    if(e.key==='Home')resetView()
    if(!e.key.startsWith('Arrow'))return
    e.preventDefault();rotate(((e.key==='ArrowRight')-(e.key==='ArrowLeft'))*.18,((e.key==='ArrowDown')-(e.key==='ArrowUp'))*.15)
  }
  $('.hs-reset-view').onclick=resetView
  $('.hs-reset').onclick=()=>{profile=initialPose(newProfile());refresh();resetView()}
  const file=$('input[type=file]')
  $('.hs-import').onclick=()=>file.click()
  file.onchange=async()=>{
    const selected=file.files[0];file.value=''
    if(!selected)return
    try{
      if(selected.size>65536)throw Error('Choose a hand preset under 64 KB.')
      profile=parseProfile(await selected.text());refresh();result.textContent='Preset imported. Preview before applying.'
    }catch(error){result.textContent=error instanceof SyntaxError?'That file is not valid JSON.':error.message}
  }
  $('.hs-export').onclick=()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(profile,null,2)],{type:'application/json'}))
    link.download='humanoit-hands.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  const library=$('.hs-library')
  async function reload(){
    try{
      const rows=await listHands()
      library.replaceChildren(new Option(rows.length?'Choose a preset':'No saved presets',''),...rows.map(r=>new Option(r.name,r.id)))
      library.onchange=()=>{
        const row=rows.find(r=>r.id===library.value)
        if(row){profile=structuredClone(row.identity);refresh()}
      }
    }catch{result.textContent='Library unavailable. You can still export a JSON file.'}
  }
  const save=$('.hs-save')
  save.onclick=async()=>{
    save.disabled=true
    try{
      const row=await saveHands($('.hs-name').value,profile)
      await reload();library.value=row.id;result.textContent='Saved to My presets.'
    }catch(error){result.textContent=error.message}
    finally{save.disabled=false}
  }
  apply.onclick=()=>{
    showOriginal(false)
    try{localStorage.setItem(profileKey,JSON.stringify(profile))}
    catch{result.textContent='Browser storage is unavailable. Export your preset instead.';result.scrollIntoView({block:'nearest'});return}
    if(returnTo)location.assign(returnTo)
    else {result.textContent='Default saved on this device.';result.scrollIntoView({block:'nearest'})}
  }
  refresh();reload()
  function noPreview(){
    render=null;$('.hs-loading').hidden=false;$('.hs-loading').textContent='3D preview unavailable. Reload in a WebGL 2 browser.'
    container.querySelectorAll('.hs-preview button').forEach(button=>button.disabled=true)
  }
  canvas.addEventListener('webglcontextlost',noPreview)
  try{
    render=await viewer(canvas);new ResizeObserver(draw).observe(canvas);render(profile,pose,yaw,pitch);$('.hs-loading').hidden=true
  }catch(error){console.warn('Hand studio preview unavailable',error);noPreview()}
}
