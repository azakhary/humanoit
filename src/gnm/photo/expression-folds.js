// The folds that an expression draws in a photo, as expression maps, which bring them back
// with the same actions of the face and let them go with it.
import {posedActions,posedChannels,poseKey} from '../../skin/posed-settings.js'
import {mapSize as N} from '../../skin/face-map.js'
import {foldAt} from './photo-skin.js'
import {box,clamp,location} from '../../app/appearance/transfer.js'

// Brows, eyes, the nose and lips are dark without a fold. From 0 on them to 1 beside them.
const features=[[37,24,26,13],[32,8,23,15],[0,-22,17,25],[0,-68,36,17]]
const bare=(x,y)=>Math.min(...features.map(([cx,cy,w,h])=>clamp(6*(Math.hypot((Math.abs(x)-cx)/w,(y-cy)/h)-.85))))
// How much darker or lighter than the skin around it each point is, as a logarithm.
function relief(atlas){
  const weight=new Float32Array(N*N),light=new Float32Array(N*N)
  atlas.forEach((c,i)=>{
    const [x,y]=location(i)
    if(!c||bare(x,y)<.5)return
    weight[i]=1
    light[i]=Math.log(10+.21*c[0]+.68*c[1]+.11*c[2])
  })
  const near=box(light,1),nearby=box(weight,1),around=box(light,15),area=box(weight,15)
  const relief=light.map((_,i)=>weight[i]&&area[i]>200?near[i]/nearby[i]-around[i]/area[i]:0)
  // Light from one side fills the fold on the other, which is as deep.
  return {depth:relief.map((v,i)=>Math.min(v,.8*relief[i+N-1-2*(i%N)])),weight,area}
}
// The colour of a map is that of the deepest fold, and its mask how deep each point lies.
const deepest=.63
// Across a texel, for skin that folds about a millimetre wide.
const slope=.85
// photo and render: the same face in the same expression on the chart of the skin, and what
// that expression drives on each side. Returns how deep each action folds, and the skin of the
// photo with only as much of the folds as the expression leaves unexplained.
export function expressionFolds(photo,render,weights){
  const {depth:seen,weight,area}=relief(photo),{depth:drawn}=relief(render),depths={},rest=[]
  // A photo teaches the expressions it shows. One it only hints at would come out with the folds
  // of another, several times as deep.
  const hint=.25,shown=action=>((weights.left[action]??0)+(weights.right[action]??0))/2>hint
  const plain=[0,1,2].map(k=>box(Float32Array.from(photo,(c,i)=>weight[i]&&c[k]),15))
  for(let i=0;i<N*N;i++){
    const [x,y]=location(i),fold=photo[i]&&foldAt(x,y)
    if(!fold||!weight[i]||area[i]<=200)continue
    const by=fold.by.filter(shown),part=fold.part*bare(x,y),side=weights[x>0?'left':'right']
    const total=actions=>actions.reduce((sum,action)=>sum+(side[action]??0),0),drive=clamp(total(by),hint)
    if(total(fold.by)<.08){
      rest[i]=photo[i]
      continue
    }
    const missing=by.length?Math.min(0,seen[i]-drawn[i]):0,depth=part*clamp((1-Math.exp(missing))/deepest/drive)
    const left=Math.min(0,part*missing-Math.log(1-drive*depth*deepest))
    rest[i]=photo[i].map((v,k)=>(v+part*(plain[k][i]/area[i]-v))*Math.exp(.6*left))
    if(depth)for(const action of by)(depths[action]??=new Float32Array(N*N))[i]=depth
  }
  return {depths,rest}
}

const name='Photo folds'
const linear=v=>((v/255+.055)/1.055)**2.4
async function picture(paint,save){
  const canvas=Object.assign(document.createElement('canvas'),{width:N,height:N}),g=canvas.getContext('2d',{alpha:false})
  const image=g.createImageData(N,N)
  // Images start at the crown, the chart at the chin.
  for(let i=0;i<N*N;i++)image.data.set([...paint((N-1-Math.floor(i/N))*N+i%N),255],4*i)
  g.putImageData(image,0,0)
  const blob=await new Promise(done=>canvas.toBlob(done,'image/png'))
  return save(new Uint8Array(await blob.arrayBuffer()),name,{width:N,height:N})
}
// Puts them in the place of those of an earlier photo, and leaves the maps of an artist alone.
export async function keepFolds(state,depths,skin,save){
  const attachments={...state.attachments},look={...state.look}
  // Blood shows through a stretched fold, so it takes more green and blue than red.
  const tint=skin.map((v,k)=>Math.round(128-127*linear(v)*deepest*[.88,1,1.03][k]))
  for(const action of posedActions){
    const key=poseKey(action),slots=posedChannels.map(channel=>key+channel),depth=depths[action]
    for(const slot of slots)if(attachments[slot]?.name===name)delete attachments[slot]
    if(!depth||slots.some(slot=>attachments[slot]))continue
    const tilt=(i,step)=>clamp(128+127*slope*(depth[i+step]-depth[i-step])/Math.max(.25,depth[i]),1,255)
    attachments[key+'Color']=await picture(()=>tint,save)
    attachments[key+'Normal']=await picture(i=>[tilt(i,1),tilt(i,N),255],save)
    attachments[key+'Mask']=await picture(i=>Array(3).fill(255*depth[i]),save)
    Object.assign(look,{posedMaps:true,[key+'ColorDelta']:true,[key+'NormalDelta']:true,[key+'DirectX']:false,[key+'MaskInverted']:false})
  }
  return {...state,attachments,look}
}
