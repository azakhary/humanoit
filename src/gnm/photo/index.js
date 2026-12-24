// How this head learns a person from photos. The reference board, Auto Align and Solve
// appearance ask this object for what a photo means here, and keep their own steps.
import {fitLowerHair} from './beard.js'
import {containBrows} from './brow-target.js'
import {fitPerson} from './fit-person.js'
import {screenTarget} from './screen-target.js'
import {skinReader} from './skin-reader.js'

const labels={face:'Face',performance:'Face and expression',expression:'Expression',eyes:'Eyes',mouth:'Mouth',photo:'Photo placed'}

async function fit(ctx,state,pairs,scope,lead,progress){
  const list=pairs.map(({key,angle,layer,item})=>{
    const image=layer.querySelector('img')
    return {key,angle,image:image.src?image:null,flip:item().flip}
  })
  const fitted=await fitPerson(ctx,state,list,scope,list[pairs.indexOf(lead)],progress)
  if(fitted.error)return fitted
  const {photos,error}=fitted.info.person
  const summary=labels[scope]+(scope==='photo'?'':' fitted to '+(photos>1?photos+' photos':'the photo'))+' · typical landmark gap '+error.toFixed(1)+' mm'
  return {...fitted,info:{...fitted.info,summary}}
}

// Hundreds of landmarks place a person more closely than the few of Solve appearance, which are
// off by millimetres and misread a wide open mouth. They still tell a photo that was never aligned.
function placed(marks,height){
  const near=marks.filter(m=>Math.hypot(m.dx,m.dy)*height<.012)
  return near.length>.85*marks.length?near:undefined
}

export const photos={
  // What a photo can change.
  scopes:[['face','Face'],['performance','Face + expression'],['expression','Expression only'],
    ['eyes','Eyes only'],['mouth','Mouth only'],['photo','Photo only']],
  title:'Choose what to fit. The face learns from every photo, the expression from the one in view.',
  fit,placed,browTarget:containBrows,skin:skinReader,beard:fitLowerHair,screen:screenTarget
}
