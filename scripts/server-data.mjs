// Write the verified character files for the Rust backend in server/. The
// conversions run here once instead of on every start.
import {createHash} from 'node:crypto'
import {mkdir,readdir,rename,rm,stat,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {localModelOnly} from './character-runtime/isolated.mjs'
import {previewHome} from './start-editor.mjs'
import {importPins,importPrefix} from '../src/character/legacy-pins.js'
import {webObjects} from '../services/feature-objects.mjs'

export async function writeRoutes(out,files,library){
  const objects=join(out,'objects'),routes={}
  await mkdir(objects,{recursive:true})
  for(const [path,data] of files){
    const sha256=createHash('sha256').update(data).digest('hex')
    routes[path]={sha256,bytes:data.length}
    const target=join(objects,sha256)
    if((await stat(target).catch(()=>null))?.size===data.length)continue
    await writeFile(target+'.part',data)
    await rename(target+'.part',target)
  }
  const pins=Object.fromEntries([...library].map(([path,{bytes,sha256}])=>[path,{bytes,sha256}]))
  await writeFile(join(out,'routes.json.part'),JSON.stringify({routes,library:pins}))
  await rename(join(out,'routes.json.part'),join(out,'routes.json'))
  const used=new Set(Object.values(routes).map(row=>row.sha256))
  for(const name of await readdir(objects))if(!used.has(name))await rm(join(objects,name))
}

async function main(out){
  const {routes,legacy}=await localModelOnly(previewHome(),true)
  for(const name of ['manifest.json',...Object.values(importPins).map(([,sha256])=>sha256)]){
    const data=await legacy(importPrefix+name)
    if(data)routes.set(importPrefix+name,data)
  }
  await writeRoutes(out,routes,webObjects)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1})
