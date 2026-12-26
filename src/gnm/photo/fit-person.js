import {faceSettings} from '../../head/catalog.js'
import {startCamera} from '../likeness/camera.js'
import {beside} from '../likeness/marks.js'
import {encodePerson,isPerson} from '../likeness/person.js'
import {project,solvePerson} from '../likeness/solve.js'
import {chinLight,stubbled} from './beard-shade.js'
import {wearPerson} from './person-scopes.js'
import {onScaledHead,photoPlacement,scaledCamera} from './photo-placement.js'
import {readHead} from './read-head.js'
import {findHead} from './find-head.js'

// What a chin as dark as stubble makes of the odds between a man and a woman.
const beard=6
const prepared=new WeakMap()
function landmarksOf(ctx,vertices){
  const {likeness}=ctx.body.head
  if(!prepared.has(likeness))prepared.set(likeness,likeness.points(vertices,beside))
  return prepared.get(likeness)
}

// The face, the expression and the camera behind the photos of one person, each {key, angle,
// image, flip, lamplit}. image is missing while it loads, and lamplit tells that lamps shade a
// chin as stubble would. The expression comes from the photo lead.
export async function fitPerson(ctx,state,photos,scope,lead,progress){
  const {head}=ctx.body,{likeness}=head,skip=[],seen=[]
  for(const photo of photos){
    await progress('Finding the head in '+photo.angle.toLowerCase(),true)
    if(!photo.image){skip.push(photo.angle+' is still loading');continue}
    const found=await findHead(photo.image,photo.flip)
    if(found.error)skip.push(photo.angle+' · '+found.error)
    else seen.push({photo,...found})
  }
  if(!seen.length)return {error:(skip.join(' · ')||'Add a photo')+'. Try a clearer photo or a closer crop.'}
  const {people}=seen[0],points=landmarksOf(ctx,seen[0].vertices),{channels}=likeness,rest=channels.map(()=>0),nobody={shape:[],eyes:{}}
  const eye=points.eyeOf,skin=points.local.map(i=>i<head.vertexCount)
  // Teeth and the tongue say nothing about the person, and nothing outside the photo was seen.
  const views=seen.map(({photo,uv,sigma,ratio})=>({photo,uv,sigma,ratio,
    weight:sigma.map((_,i)=>Math.abs(uv[2*i])>ratio/2||Math.abs(uv[2*i+1])>.5?0:skin[i]?1:eye[i]>=0?.5:0)}))
  // Marks on the far side of a turned head lie on other skin.
  function stubble(cameras){
    const chins=seen.flatMap(({photo:{image,flip,lamplit},...found},f)=>
      lamplit||Math.abs(cameras[f][0])>30?[]:[chinLight(image,flip,found,head,points)]).filter(Number.isFinite)
    return chins.length?stubbled(chins.reduce((s,v)=>s+v,0)/chins.length):0
  }
  // The solver knows the head at its published size. A scaled head stands closer.
  const {scale=1}=state.head,plain=s=>({...s,head:{...s.head,scale:1}})
  const solve=async(state,held,text)=>{
    const view=readHead(ctx,plain(state)),world=view.frame(points.place(view.base,view.eyeAt,nobody,rest))
    const input=views.map(({uv,sigma,weight})=>({uv,sigma,weight,start:startCamera(world,uv,sigma,weight)}))
    const fit=await solvePerson({points,people,photos:input,view,held,options:{channels,unlikely:[beard*stubble(input.map(({start})=>start)),0]},progress:part=>progress(text+' · '+Math.round(100*part)+'%')})
    fit.photos.forEach((photo,f)=>{
      photo.bare=onScaledHead(view.frame(points.place(view.base,view.eyeAt,fit,photo.values,photo.sealed,false)),scale)
      photo.marks=onScaledHead(fit.parts[f].world,scale)
      photo.camera=scaledCamera(photo.camera,scale)
    })
    return fit
  }
  const reshapes=scope!=='photo'&&scope!=='expression',expressive=scope==='performance'||scope==='expression'
  const inView=seen.findIndex(({photo})=>photo===lead),lasting=Math.max(0,inView)
  if(expressive&&inView<0&&photos.includes(lead))return {error:'The expression comes from the photo in view. '+skip.join(' · ')+'.'}
  const still=s=>({...s,head:{...s.head,expression:{},rawExpression:{}}})
  let fit
  if(reshapes)fit=await solve(still({...state,head:faceSettings('neutral')}),[],'Fitting the face')
  // On a face fitted to photos the person is known. On any other the photo shows
  // somebody else, whose features must not pass for an expression.
  else if(scope==='expression')fit=await solve(still(isPerson(state.head.preset)?state:{...state,head:faceSettings('neutral')}),
    isPerson(state.head.preset)?['person']:[],'Fitting the expression')
  const next={...state,head:structuredClone(state.head),look:{...state.look},attachments:{...state.attachments}}
  if(reshapes)wearPerson(next,scope,encodePerson(fit))
  if(expressive){
    const {values,sealed}=fit.photos[lasting]
    next.head.expression={}
    next.head.rawExpression=Object.fromEntries(channels.flatMap((name,k)=>values[k]>.004?[[name,+values[k].toFixed(3)]]:[]).concat(sealed?[['mouthLipsTogether',1]]:[]))
  }
  if(!fit)fit=await solve(state,['person','expression'],'Placing the photos')
  const cameras=fit.photos.map(({camera})=>camera)
  const errors=views.map((view,f)=>{
    const world=fit.photos[f].marks,at=[0,0],list=[]
    for(let k=0;k<view.sigma.length;k++)if(view.weight[k]===1){
      project(cameras[f],world,at,0,3*k)
      list.push(Math.hypot(at[0]-view.uv[2*k],at[1]-view.uv[2*k+1]))
    }
    return 1000*Math.exp(cameras[f][4])/scale*list.sort((a,b)=>a-b)[list.length>>1]
  })
  const clear=views.map(({sigma,weight})=>sigma.filter((_,i)=>weight[i]).sort()[Math.floor(.6*weight.filter(Boolean).length)])
  // Where a mark lies beside its vertex in photo f, in heights of the photo.
  const offset=(f,k)=>{
    const [[x,y],[a,b]]=[fit.photos[f].marks,fit.photos[f].bare].map(world=>{const at=[0,0];project(cameras[f],world,at,0,3*k);return at})
    return {x:x-a,y:y-b}
  }
  return {state:next,skip,fit,points,people,seen:views,placements:views.map(({photo,ratio},f)=>[photo.key,photoPlacement(photo.angle,cameras[f],ratio)]),
    views:views.map(({photo,uv,sigma,weight},f)=>({key:photo.key,angle:photo.angle,spans:[],marks:Array.from(sigma,(s,i)=>i).filter(i=>weight[i]&&sigma[i]<=clear[f])
      .map(i=>({id:head.ids[points.local[i]],vertex:true,beside:offset(f,i),photo:{x:uv[2*i],y:uv[2*i+1]}}))})),
    info:{mode:'face',changed:scope==='photo'?0:1,person:{photos:views.length,scope,error:Math.max(...errors)}}}
}
