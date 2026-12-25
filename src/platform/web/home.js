// Project access for the Next.js start page in web/. Vite emits this as
// home-data.js, so both pages share one copy of the storage code.
import './companion.js'
import {openProjectStore} from './project-store.js'
import {catalog,chooseFolder,duplicateRow,projectStore} from '../../app/project-catalog.js'
import {readFile} from '../../app/ui.ts'
import {leave} from './handoff.js'
import pkg from '../../../package.json' with {type:'json'}

const version='v'+pkg.version.replace(/^(\d+\.\d+)\.0$/,'$1')
let opening
export function openHome(){
  return opening??=openProjectStore().then(()=>({
    version,catalog,chooseFolder,open:leave,
    pickFile:()=>readFile('.humanoit,.ultrahuman,.forma,.zip,.json'),
    folder:()=>({name:projectStore.projectsName,connected:projectStore.connected,sessionOnly:projectStore.sessionOnly,
      database:!!projectStore.managed}),
    choose:()=>projectStore.choose(),
    authorize:()=>projectStore.authorize(),
    forget:()=>projectStore.forget(),
    duplicate:duplicateRow,
    rename:({file,folderId},name)=>projectStore.rename(file,name,folderId),
    remove:({file,folderId})=>projectStore.remove(file,folderId),
    subscribe(changed){
      window.addEventListener('humanoit-projects-changed',changed)
      return ()=>window.removeEventListener('humanoit-projects-changed',changed)
    }
  }))
}
