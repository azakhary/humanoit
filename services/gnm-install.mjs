// Makes the two GNM packages out of the publisher's files. package-service.mjs calls these by
// the name of the package, with a private folder to work in.
import {once} from 'node:events'
import {mkdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {SetupError,verifiedSource} from './character-download.mjs'
import {gnmSource} from './gnm-source.mjs'

// Each publisher file is verified by size and digest before it is converted. A cancelled or killed
// installation goes on from the files that it had finished.
async function fetchSources(list,{kept,download,progress,signal}){
  await mkdir(kept,{recursive:true,mode:0o700})
  const files=[]
  let done=0
  for(const {name,...source} of list){
    const file=join(kept,name)
    if(!await verifiedSource(file,source))await download(file,source,n=>progress(done+n),signal)
    progress(done+=source.bytes)
    files.push(file)
  }
  return files
}
// Either conversion computes for seconds without a pause, which must not keep the server from
// answering. An editor that hears nothing drops the connection, and with it this installation.
async function convertAside(module,name,files,{kept,signal},body){
  const worker=new Worker(new URL('./gnm-worker.mjs',import.meta.url),{workerData:{module,name,files,body}})
  try{return (await once(worker,'message',{signal}))[0]}
  finally{
    await worker.terminate()
    if(!signal.aborted)await rm(kept,{recursive:true,force:true})
  }
}
export async function gnm(options){
  const files=await fetchSources([gnmSource.body,gnmSource.expressions],options)
  return convertAside('./gnm-convert.mjs','convertGnm',files,options)
}
export async function gnmFace(options){
  const body=await options.mounted('gnm').catch(()=>{throw new SetupError('Open a GNM body first, which downloads it. Photo fitting is built for that body.')})
  const {model,metadata}=gnmSource.landmarks
  const files=await fetchSources([model,metadata,gnmSource.expressions,gnmSource.people],options)
  return convertAside('./gnm-landmarks.mjs','convertLandmarks',files,options,body)
}
