// The counter describes work, not elapsed time. A step can report a more
// specific action without changing the number of steps or starting a timer.
export const stepText=(current,total,label)=>current+'/'+total+' · '+label

// Give a foreground label a frame before synchronous work can replace it.
// Background tabs can stop delivering animation frames altogether.
export function paintStep(){
  if(typeof requestAnimationFrame!=='function'||document.hidden)return
  return new Promise(resolve=>{
    const fallback=setTimeout(resolve,100)
    requestAnimationFrame(()=>{
      clearTimeout(fallback)
      setTimeout(resolve,0)
    })
  })
}

export function steps(target,labels,bar,start){
  const keys=Object.keys(labels)
  let previous
  function show(key,label=labels[key]){
    const index=keys.indexOf(key)
    if(index<0)return
    const next=show.current&&show.current!==key
    if(show.current===key&&previous===label)return
    show.current=key
    previous=label
    const [action,name]=Array.isArray(label)?label:[label]
    target.textContent=stepText(index+1,keys.length,action)
    if(name){
      const file=document.createElement('span')
      file.translate=false
      file.textContent=' '+name
      target.append(file)
    }
    if(bar){
      bar.max=keys.length
      bar.value=index // Completed steps. The current one is still in progress.
    }
    if(next)return paintStep()
  }
  show(start??keys[0])
  return show
}

export const projectSteps=(open='Opening project…')=>({
  open,
  identity:'Preparing head and body…',
  viewport:'Preparing viewport…',
  materials:'Loading materials and scene…',
  render:'Rendering viewport…',
  finish:'Finishing setup…'
})

export const startupSteps={
  workspace:'Preparing the studio…',
  body:'Reading body model…',
  rig:'Preparing face and rig…',
  ...projectSteps()
}

export function startupProgress(loading,body=startupSteps.body){
  return steps(loading.querySelector('[role=status]'),{...startupSteps,body},loading.querySelector('progress'),'body')
}

export const saveSteps=(file=false)=>({
  snapshot:'Preparing project…',
  preview:'Generating project preview…',
  ...(file?{pack:'Packing project…'}:{}),
  save:file?'Saving project…':'Saving locally…'
})

export function exportSteps(kind){
  const maps=kind==='maps'||kind==='faceMaps'
  return {
    prepare:'Preparing export…',
    ...(maps?{face:'Baking face textures…'}:{build:'Generating export file…'}),
    ...(kind==='maps'?{body:'Baking body textures…'}:{}),
    ...(maps?{pack:'Packing textures…'}:{}),
    save:'Saving file…'
  }
}
