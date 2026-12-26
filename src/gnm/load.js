// The code of the GNM body, each part loaded when it is needed. src/app/body-contract.js says what for.
import {directLibrary} from '../platform/library-cache.js'
import {addPackageFiles,hasPackageFile} from '../platform/pack-reader.js'
import {gnm} from './engine.js'

const page=typeof document!=='undefined'
async function pageBytes(gnmBytes){
  if(directLibrary||!hasPackageFile(gnm.file)){
    const {ensureModel,modelBytes}=await import('../app/package-install.js')
    if(directLibrary)return modelBytes('gnm')
    if(!await ensureModel('gnm'))throw new DOMException('Package installation cancelled.','AbortError')
    // Another tab may have installed it.
    addPackageFiles([gnm.file])
  }
  return gnmBytes()
}
export async function load({onProgress}={}){
  const [{gnmBytes},{loadGnmBytes}]=await Promise.all([import('./pack.js'),import('./index.js')])
  onProgress?.(0)
  const bytes=await (page?pageBytes(gnmBytes):gnmBytes())
  onProgress?.(.6)
  const body=loadGnmBytes(bytes)
  // The editor adds controls and photo fitting, which need a page.
  if(page){
    const [{panels},{photos}]=await Promise.all([import('./panels.js'),import('./photo/index.js')])
    body.panels=panels
    body.head.photos=photos
  }
  onProgress?.(1)
  return body
}
export const loadFootStudy=async()=>(await import('./foot-study.js')).loadFootStudy()
