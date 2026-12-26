// The brow fit compares narrow bands across the visible brow. Hair that it draws above and below
// them would cost nothing, so this target reads the skin there too.
import {cols,half,samples} from '../../app/auto-align/brow-image.js'

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const lum=(data,k)=>.28*data[k]+.57*data[k+1]+.15*data[k+2]

export function containBrows(target,photo,frame){
  const {rect,sides}=target,bands=sides.map(side=>side.map(q=>{
    // Above and below what the band sees. The step is a row of its own times stride.
    const beyond=[],stride=Math.max(1,1/q.pitch)
    for(const way of [-1,1])for(let d=q.radius;d*q.pitch<.22*frame.span;d+=stride){
      const [a,b]=frame.image(q.u,q.v+way*d*q.pitch)
      beyond.push([Math.round(a),Math.round(b)])
    }
    return {q,beyond,stride}
  }))
  const seen=bands.flat().flatMap(({beyond})=>beyond.map(([a,b])=>[clamp(a,0,photo.width-1),clamp(b,0,photo.height-1)]))
  // The fit renders and samples this part of the photo.
  const left=Math.min(rect.x,...seen.map(p=>p[0])),top=Math.min(rect.y,...seen.map(p=>p[1]))
  const right=Math.max(rect.x+rect.width-1,...seen.map(p=>p[0])),bottom=Math.max(rect.y+rect.height-1,...seen.map(p=>p[1]))
  Object.assign(rect,{x:left,y:top,width:right-left+1,height:bottom-top+1})
  const around=(beyond,{width,height,data})=>beyond.map(([a,b])=>
    a<left||b<top||a>=left+width||b>=top+height?0:lum(data,4*(a-left+width*(b-top))))

  // The hair is no lighter than the darkest pixels of the visible brow, however much skin
  // shows between the strands.
  const dark=sides.flat().filter(q=>q.visible&&q.goal.mass>2).flatMap(({indices,radius})=>
    Array.from({length:samples},(_,j)=>j).filter(j=>Math.abs(((j/cols)|0)-half)<radius/2)
      .map(j=>photo.data[4*(indices[2*j]+photo.width*indices[2*j+1])+1])).sort((a,b)=>a-b)
  return {...target,lightest:Math.max(24,1.15*(dark[Math.floor(.12*dark.length)]??161)),
    prepare(background){
      target.prepare(background)
      for(const band of bands.flat())band.bare=around(band.beyond,background)
    },
    compare(image,inspect){
      const {parts,total,details}=target.compare(image,inspect)
      let spilled=0
      bands.forEach((side,s)=>{
        for(const {q,beyond,stride,bare} of side){
          const spill=around(beyond,image).reduce((sum,v,i)=>sum+(bare[i]>24?clamp(1-v/bare[i]-.06):0),0)*stride
          const r=Math.sqrt(q.w)*(q.i<10?1.25:1)*spill*.45
          parts[s].push(r);spilled+=r*r
        }
      })
      return {parts,total:total+spilled,details}
    }}
}
