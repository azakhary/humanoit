import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {problem,valid} from '../project-file.js'
import {companionProjects,projectsRoute} from './companion-projects.js'

export const databaseName='This computer'
const send=(path,options={})=>fetch(path,{...options,headers:{'X-Humanoit':'projects',...options.headers},
  cache:'no-store',mode:'same-origin',redirect:'error'})
async function json(response){
  const body=await response.json().catch(()=>null)
  if(!response.ok)throw problem(response.status,body?.error||'Could not access the project database.')
  return body
}
export function renamed(bytes,name){
  const files=unzipSync(bytes)
  files['project.json']=strToU8(JSON.stringify({...JSON.parse(strFromU8(files['project.json'])),name}))
  return zipSync(files,{level:6})
}

// The Rust backend in server/ answers the Companion project protocol from a
// SQLite file, so saving works before a folder has been chosen.
export async function localDatabase(announced=()=>document.documentElement.dataset.storage){
  if(announced()!=='sqlite')return null
  try{
    const {id}=await json(await send(projectsRoute+'/info'))
    const files=companionProjects(id,send,databaseName)
    const at=file=>projectsRoute+'?file='+encodeURIComponent(file)
    return {id,projects:{name:databaseName},sessionOnly:false,files:{...files,
      async list(){
        return (await files.list()).map(row=>({...row,
          thumb:row.hasThumbnail?at(row.file)+'&thumbnail=1&v='+row.version.slice(0,12):null}))
      },
      async rename(file,name){
        const next=name+'.humanoit'
        if(!valid(next))throw problem(400,'Use a name without / \\ : * ? " < > or |.')
        const row=await json(await send(at(file)+'&to='+encodeURIComponent(next),{method:'PATCH'}))
        const {bytes,version}=await files.read(row.file)
        return files.save(row.file,renamed(bytes,name),version)
      },
      async remove(file){
        const {id}=await json(await send(at(file),{method:'DELETE'}))
        return async()=>json(await send(projectsRoute+'/restore?id='+id,{method:'POST'}))
      }
    }}
  }catch(error){
    console.warn('Project database unavailable',error)
    return null
  }
}
