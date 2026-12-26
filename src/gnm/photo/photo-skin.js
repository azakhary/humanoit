// What an expression and a beard do to the skin in a photo, apart from the skin itself. For
// faces whose shape and expression a photo gave.
import {clamp,confidence,location,measure,middle,patch} from '../../app/appearance/transfer.js'

const mix=(a,b,t)=>a.map((v,i)=>v*(1-t)+b[i]*t)
// The zones of measure, and the middle colour of all skin between brow and mouth. A photo
// lights one side of a face more than the other, so no patch of it tells how dark the skin is.
export function tones(atlas){
  const zones=measure(atlas),bare=atlas.filter((colour,i)=>{
    const [x,y]=location(i)
    return colour&&y>-50&&y<24&&confidence(x,y,zones.cheek,zones.cheek)>.5
  })
  return {...zones,face:middle(bare)}
}
// The same for a render. The portrait blushes the cheeks on top of the colour of the skin, and a
// photo of a pale cheek must not turn all other skin yellow to make up for it. So the tone is
// that of the forehead and the chin, as bright as the whole face.
export function renderTones(atlas){
  const zones=tones(atlas),plain=middle([...patch(atlas,[0,46,38,10]),...patch(atlas,[0,-90,15,8])])
  const light=([r,g,b])=>.21*r+.68*g+.11*b,k=light(zones.face)/light(plain)
  return {...zones,face:plain.map(v=>v*k)}
}
// How strongly stubble shades the point of the chin, from 0 to 1. Shade alone leaves it at
// four fifths of the cheeks and of the hollow under the lip. A photo that ends above the
// point of the chin tells nothing.
export function stubble(atlas,goal){
  const zone=[0,-97,22,8],point=patch(atlas,zone),whole=patch(atlas.map((_,i)=>i),zone).length
  if(point.length<whole/2)return
  return clamp((.79-middle(point)[1]/Math.sqrt(goal.cheek[1]*goal.chin[1]))/.11)
}
// The skin under stubble has the tone of the cheeks, a little deeper.
export function shaved(goal,beard){
  const skin=goal.cheek.map(v=>.95*v)
  return {...goal,chin:mix(goal.chin,skin,beard),jaw:mix(goal.jaw,skin,beard)}
}
// Folds are shadows of the expression, which a face that takes the expression off again must
// not keep in its skin. Each runs from one point to another, some millimetres wide, on both
// sides of the face, and comes with the actions of an expression map.
const folds=[
  {from:[17,-20],to:[37,-68],width:12,by:['smile','sneer']},
  {from:[0,-14],to:[0,30],width:15,by:['frown','sneer']},
  {from:[0,41],to:[30,43],width:11,by:['raise','frown']},
  {from:[52,12],to:[58,-6],width:9,by:['squint','smile']}
]
// The fold that a point of the chart lies in, and how far in, from 0 at its edge to 1.
export function foldAt(px,y){
  const x=Math.abs(px)
  let nearest
  for(const {from:[ax,ay],to:[bx,by],width,by:actions} of folds){
    const dx=bx-ax,dy=by-ay,t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))
    const inside=clamp(2.2*(1-Math.hypot(x-ax-t*dx,y-ay-t*dy)/width)),part=inside*inside*(3-2*inside)
    if(part>(nearest?.part??0))nearest={part,by:actions}
  }
  return nearest
}
// rest: what the skin shows there without the expression, where that is known.
export function withoutFolds(atlas,rest){
  return atlas.map((colour,i)=>foldAt(...location(i))?rest?.[i]:colour)
}
// The beard that goes with that much stubble, thinner on the cheeks than on the chin. One that
// somebody trimmed stays, unless the photo shows a bare chin.
export function beardOf(look,beard){
  if(beard===undefined)return {}
  if(!beard)return look.beardDensity?{beardDensity:0}:{}
  if(look.beardDensity)return {}
  // Strands are finer than the plain hairs without face fidelity, and measured in millimetres.
  if(look.faceFidelity===true)return {beardDensity:Math.round(10+85*beard),beardLengthMm:Math.round(4+26*beard)/10,beardCheeks:30}
  return {beardDensity:Math.round(20+50*beard),beardLength:Math.round(20*beard),beardCheeks:30}
}
