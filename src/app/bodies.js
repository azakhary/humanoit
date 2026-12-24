import {gnm} from '../gnm/engine.js'

// Bodies that plug in beside MetaHuman and Momentum. A line here is all it takes for the
// editor to offer one.
export const added={gnm}

// MetaHuman and the added bodies have a whole figure: a head with a face and a scalp,
// separate fingers and toes, and the joints that hair, clothes and motions are made for.
export const hasFigure=engine=>engine==='epic'||Object.hasOwn(added,engine)

// The lines about the licence of its data that every export of an added body carries.
export const bodyNotice=engine=>added[engine]?.notice??[]

// The controls that a body adds at a named place of a panel.
export const extras=(ctx,place)=>ctx.body.panels?.[place]?.(ctx)??[]

// Without the MetaHuman pack the editor opens with an added body that is installed, unless
// the address or the chosen project asks for a MetaHuman.
let opening='epic'
export const openingEngine=()=>opening
export function openWithoutPack(choice,installed=[]){
  if(history.state?.needsPack||(new URL(location.href).searchParams.get('engine')||choice?.engine)==='epic')return false
  const engine=Object.keys(added).find(engine=>installed.includes(added[engine].file))
  if(engine)opening=engine
  return !!engine
}

// Such a page read empty MetaHuman tables and keeps them, whatever is installed meanwhile.
export class MissingPack extends Error{}
export function checkPack(engine){
  if(engine==='epic'&&opening!=='epic')throw new MissingPack('This page opened without the MetaHuman files. Save your work and reload the page, then open the MetaHuman from the start page. It helps you to set the files up.')
}
// Which project a tab shows is only known once the editor runs. For a MetaHuman the page then
// opens again on the setup of its pack, which names a file that has to be chosen again.
export function askForPack(file){
  history.replaceState({...history.state,needsPack:file??true},'')
  location.reload()
}
