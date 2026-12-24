import {ImageEmbedder} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import {unpackArchive} from '../format.js'
import {readPeople} from '../likeness/people.js'
import {modelBytes} from '../../app/package-install.js'

// Google's GLR model marks vertices of the GNM head in a square picture and tells how
// sure it is of each. The embedder runs any network that takes one picture and hands
// back its outputs in order: x and y of every mark, then their variances, in pixels.
let pending
function network(){
  return pending??=modelBytes('gnmFace').then(async bytes=>{
    const {network,vertices,size,margin,...rest}=unpackArchive(bytes)
    const embedder=await ImageEmbedder.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
      baseOptions:{modelAssetBuffer:network,delegate:'CPU'},runningMode:'IMAGE'})
    return {embedder,size,margin,vertices:Array.from(vertices),people:readPeople(rest)}
  }).catch(e=>{pending=undefined;throw e})
}

// The crop has settled once it hardly moves.
const settled=(a,b)=>{
  const cut=(p,q)=>Math.max(0,Math.min(p+a.side,q+b.side)-Math.max(p,q)),both=cut(a.x,b.x)*cut(a.y,b.y)
  return both/(a.side**2+b.side**2-both)>.95
}
const passes=4
// Beyond this share of the size of the head the marks are guesses.
const vague=.022

// Finds the one head of a photo, and tells how people differ. Marks come in heights of the
// photo from its middle, y upwards, on the same handedness the artist sees.
export async function findHead(image,flip=false,{small=true}={}){
  await image.decode?.()
  const {embedder,size,margin,vertices,people}=await network()
  const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=size
  const g=canvas.getContext('2d',{willReadFrequently:true})
  g.imageSmoothingQuality='high'
  function look({x,y,side}){
    const k=size/side
    g.setTransform(1,0,0,1,0,0)
    g.fillStyle='#000';g.fillRect(0,0,size,size)
    g.setTransform(flip?-k:k,0,0,k,flip?(width-x)*k:-x*k,-y*k)
    g.drawImage(image,0,0,width,height)
    const [marks,variances]=embedder.embed(canvas).embeddings.map(e=>e.floatEmbedding),n=variances.length
    const points=Float64Array.from({length:2*n},(_,i)=>(i%2?y:x)+marks[i]/k),sigma=Float64Array.from(variances,v=>Math.sqrt(v)/k)
    const box=[0,1].map(c=>{let lo=Infinity,hi=-Infinity;for(let i=c;i<2*n;i+=2){lo=Math.min(lo,points[i]);hi=Math.max(hi,points[i])}return [lo,hi]})
    const reach=Math.max(...box.map(([lo,hi])=>hi-lo)),next=reach*(1+margin)
    return {points,sigma,doubt:sigma.slice().sort()[n>>1]/reach,
      crop:{x:(box[0][0]+box[0][1]-next)/2,y:(box[1][0]+box[1][1]-next)/2,side:next}}
  }
  function follow(crop){
    let seen=look(crop)
    for(let i=1;i<passes&&!settled(crop,seen.crop);i++){
      crop=seen.crop
      if(!(crop.side>8&&crop.side<4*Math.max(width,height)))break
      seen=look(crop)
    }
    return seen
  }
  const side=Math.max(width,height)
  let best=follow({x:(width-side)/2,y:(height-side)/2,side})
  // A head that is small in the photo shows itself only from closer.
  if(small&&best.doubt>vague){
    const near=Math.min(width,height)/(width/height>.6&&width/height<1.7?1.8:1)
    const along=(whole,n)=>whole<=near?[(whole-near)/2]:Array.from({length:n},(_,i)=>i*(whole-near)/(n-1))
    for(const y of along(height,3))for(const x of along(width,3)){
      const seen=follow({x,y,side:near})
      if(seen.doubt<best.doubt)best=seen
    }
  }
  if(best.doubt>vague)return {error:'No clear head'}
  const {points,sigma,doubt}=best,ratio=width/height
  return {ratio,vertices,people,doubt,sigma:sigma.map(v=>v/height),
    uv:points.map((v,i)=>i%2?.5-v/height:(v-width/2)/height)}
}
