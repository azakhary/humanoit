const sessions=new WeakMap()
export function getUI(s){
  if(!sessions.has(s))sessions.set(s,{mode:'Library',page:'Edit',zone:0,tool:'Orbit',size:52,strength:80,cutSize:10,cutDepth:30,rootShift:20,brushDepth:12,singleGuide:false})
  return sessions.get(s)
}

// Undo and redo open a copy of the saved state. Keep the artist's page and
// brush. Picked locks refer to the groom being replaced, so they start fresh.
const kept=['page','zone','tool','size','strength','cutSize','cutDepth','rootShift','brushDepth','singleGuide','through','traceRootLine','edit']
export function keepHairTools(from,to){
  const ui=sessions.get(from)
  if(ui?.mode!=='Library')return
  const next=getUI(to)
  for(const key of kept)if(key in ui)next[key]=ui[key]
}
