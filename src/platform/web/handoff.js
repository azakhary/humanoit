import {handles} from './handles.js'

const flag='humanoit.handoff'
// The start page and the editor are separate documents. IndexedDB can carry a
// chosen File between them; a URL cannot.
export async function leave(choice,go=()=>location.assign('/editor')){
  await handles(store=>store.put(choice,'handoff'),'readwrite')
  sessionStorage.setItem(flag,'1')
  go()
}
export async function arrive(){
  if(!sessionStorage.getItem(flag))return
  sessionStorage.removeItem(flag)
  const choice=await handles(store=>store.get('handoff'))
  await handles(store=>store.delete('handoff'),'readwrite')
  return choice
}
