// Check for WebGL 2 before a hundred megabytes of character data load.
export function webglProblem(create=()=>document.createElement('canvas')){
  try{
    const gl=create().getContext('webgl2')
    if(!gl)return 'missing'
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return null
  }catch{return 'missing'}
}

export function webglMessage(){
  const panel=document.createElement('section')
  panel.className='webgl-message'
  panel.setAttribute('role','alert')
  panel.innerHTML=`<h1>3D graphics are turned off in this browser</h1>
    <p>Humanoit needs WebGL 2 to draw the character. Your projects are safe.</p>
    <ol>
      <li>Open the browser’s settings, search for “graphics acceleration” and turn it on.</li>
      <li>On Linux, remove old flags such as <code>--use-gl=desktop</code> or <code>--disable-gpu</code> from <code>~/.config/chromium-flags.conf</code>.</li>
      <li>Close every browser window, then open Humanoit again.</li>
    </ol>
    <p>To see the exact cause, open <code>chrome://gpu</code> in a new tab.</p>
    <button type="button" class="primary">Try again</button>`
  panel.querySelector('button').onclick=()=>location.reload()
  return panel
}

// The driver can reset the GPU after sleep or when memory runs out. Three
// rebuilds its resources once the browser hands the context back.
export function watchContext(canvas,{lost,restored,failed,timeout=8000}){
  let timer
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault()
    clearTimeout(timer)
    lost()
    timer=setTimeout(failed,timeout)
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    clearTimeout(timer)
    restored()
  })
}
