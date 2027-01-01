import {projectStore} from '../app/project-catalog.js'
import {project} from '../app/models.js'
import {bundle,checkOutfit,listOutfits,readProject,removeOutfit,saveOutfit} from '../app/storage.js'
import {dataLimit,folderChanged,tooLarge} from './library-file.js'

const picture=/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/
const damaged='This outfit file is damaged or was saved by a newer version of Humanoit. It was left unchanged.'
// A record of the folder may come from elsewhere. Its picture must not load anything.
const listed=({identity:{version,thumb}})=>version===1&&typeof thumb==='string'&&picture.test(thumb)

// The folder library speaks of presets.
const reword=({message,status,name})=>Object.assign(
  Error(message.replaceAll('My presets','Saved outfits').replace(/(outfit )?preset/g,'outfit')),{status,name})
async function reworded(run){
  try{return await run()}
  catch(error){throw reword(error)}
}

// Saved outfits of this browser and of the Projects folder, see docs/library.md.
export function outfitStore(store=()=>projectStore){
  const place=()=>store()?.library?.outfits??{state:'none'}
  const library=()=>{
    const found=store()?.library
    if(!found)throw folderChanged()
    return found
  }

  async function folderRows(){
    const {state,folder}=place()
    if(state==='locked')throw Error('Allow access to the Projects folder to see the outfits saved there.')
    if(state!=='ready')return []
    const records=await reworded(()=>library().list('outfit'))
    return records.filter(listed).map(({id,name,updated,identity:{thumb}})=>({id,name,updated,thumb,folder}))
  }

  // Outfits of both places. What could be read comes with the error for the rest.
  async function list(){
    const [browser,disk]=await Promise.allSettled([listOutfits(),folderRows()])
    const entries=[...disk.value??[],...browser.value??[]].sort((a,b)=>b.updated-a.updated)
    const failed=disk.status==='rejected'?disk:browser
    if(failed.status==='rejected')throw Object.assign(Error(failed.reason?.message),{entries})
    return entries
  }

  // folder is the one the dialog was opened for.
  async function save(wardrobe,thumb,name,folder){
    checkOutfit(wardrobe,name)
    const {state,folder:current}=place()
    if((folder??null)!==(current??null))throw reword(folderChanged())
    if(state!=='ready'&&state!=='locked')return saveOutfit(wardrobe,thumb,null,name)
    // The editor may keep editing while the maps are collected.
    const outfit={...project('neutral'),name:name.trim().slice(0,64),wardrobe:structuredClone(wardrobe)}
    // The permission prompt needs the click while it is fresh.
    if(state==='locked')await store().authorize()
    const data=await bundle(outfit)
    if(data.byteLength>dataLimit)throw reword(tooLarge())
    const row={id:crypto.randomUUID(),name:outfit.name,updated:Date.now()}
    const record={format:1,kind:'outfit',...row,identity:{version:1,thumb}}
    // A failure is shown. It never turns into a save in this browser.
    await reworded(()=>library().create('outfit',record,folder,data))
    return {...row,thumb,folder}
  }

  // The wardrobe of a listed outfit.
  async function load(row){
    if(!row.folder)return row.data
    const bytes=await reworded(()=>library().read('outfit',row.id,row.folder))
    try{return (await readProject(bytes,undefined,{wardrobeOnly:true})).wardrobe}
    // A failure of the browser storage says nothing about the file.
    catch(error){throw error instanceof DOMException?error:Error(damaged)}
  }

  const remove=row=>row.folder?
    reworded(()=>library().remove('outfit',row.id,row.folder,row.updated)):removeOutfit(row,null)

  return {place,list,save,load,remove,authorize:()=>store().authorize()}
}
