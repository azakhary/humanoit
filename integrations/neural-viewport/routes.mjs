import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {loadWeights} from './weights.mjs'
const root=import.meta.dirname
const pin=JSON.parse(read(join(root,'web-files.json')))
const sha=b=>createHash('sha256').update(b).digest('hex')
const files=new Map()
for(const [file,expected] of Object.entries(pin)){
 if(!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|wgsl)$/.test(file))throw Error('Invalid local module')
 const bytes=read(join(root,file))
 if(sha(bytes)!==expected)throw Error('Reconcile the browser renderer module '+file)
 files.set('/nr/'+file,bytes)
}
export function createNeuralRoutes(modelFile,{synthetic=false}={}){
 if(!modelFile&&!synthetic)throw Error('Configure a local, authorized NR model file')
 let weights,timer
 const nrRoute=(path,send,missing)=>{
 if(files.has(path))return send(200,path.endsWith('.js')?'text/javascript; charset=utf-8':'text/plain; charset=utf-8',files.get(path))
 if(!synthetic&&(path==='/nr/weights/manifest.json'||path.startsWith('/nr/weights/model/stages/'))){
   try{
    weights??=loadWeights(modelFile)
    clearTimeout(timer)
    timer=setTimeout(()=>{weights=undefined},60_000).unref()
    if(path.endsWith('/manifest.json'))return send(200,'application/json',JSON.stringify(weights.manifest))
    const b=weights.stages.get(path.slice('/nr/weights/model/'.length))
    if(!b)return missing()
    return send(200,'application/octet-stream',b)
   }catch{return send(503,'application/json','{"error":"The signed local NR model did not verify."}')}
 }
 return missing()
 }
 return {nrRoute,injectNR:memory=>injectNR(memory,synthetic)}
}
export function injectNR(memory,synthetic=false){
 const key='/editor.html',html=Buffer.from(memory.get(key)).toString()
 if(!html.includes('</body>'))throw Error('Unrecognized editor shell')
 memory.set(key,html.replace('</body>','<script type="module" src="/nr/view.js'+(synthetic?'?synthetic=1':'')+'"></script></body>'))
}
