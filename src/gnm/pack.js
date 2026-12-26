import {conversions,matchesHash} from '../../services/package-catalog.mjs'
import files from '../../services/pack-files.json' with {type:'json'}
import {createLibraryReader,directLibrary} from '../platform/library-cache.js'
import {hasPackageFile,packFetch} from '../platform/pack-reader.js'
import {digest} from '../platform/web/projects.js'

const {key}=conversions.gnm
const node=typeof window==='undefined'&&globalThis.process?.versions?.node
const unavailable='The GNM body is not installed. The editor offers to download it when it is chosen.'
// On the website the page has put the body into the storage of the browser.
const stored=createLibraryReader({request(){throw Error('Not stored.')}})

export async function gnmBytes(){
  if(node){
    const path='../../services/package-store.mjs'
    const {readMountedFile}=await import(/* @vite-ignore */ path)
    return new Uint8Array(await readMountedFile(key))
  }
  if(directLibrary)return new Uint8Array(await stored(files[key]).catch(()=>{
    throw Error('This browser did not keep the GNM body. Allow it to store site data to play motions on this body.')
  }))
  if(!hasPackageFile(key))throw Error(unavailable)
  const response=await packFetch(key.slice('Addons'.length),{
    mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store'
  })
  if(!response.ok)throw Error(unavailable)
  const bytes=await response.arrayBuffer()
  if(!matchesHash(files[key],bytes.byteLength,await digest(bytes)))throw Error('Unexpected GNM body package.')
  return new Uint8Array(bytes)
}
