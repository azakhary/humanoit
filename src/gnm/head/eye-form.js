// The shape of the opening of an eye. The published average face carries lids about a
// fifth narrower and lower than those of adults, with the inner corner almost shut
// over the tear duct and no fold above the lashes. An eye form carries that skin to
// the lid lines of an adult over the same eyeball, and models the lid plate, its fold,
// the corner by the nose and the lower lid on it.
// Positions are millimetres on the left half, with height relative to 1.6 m.
import {smooth} from '../../math/mesh.js'

const lerp=(a,b,t)=>a+(b-a)*t
export const bell=x=>Math.exp(-x*x)

// A smooth curve through points that never swings past them.
function curve(points){
  const n=points.length,slope=[],tangent=[]
  for(let i=1;i<n;i++)slope.push((points[i][1]-points[i-1][1])/(points[i][0]-points[i-1][0]))
  for(let i=0;i<n;i++){
    const a=slope[i-1]??slope[0],b=slope[i]??slope.at(-1)
    tangent.push(a*b<=0?0:2*a*b/(a+b))
  }
  return x=>{
    if(x<=points[0][0])return points[0][1]
    if(x>=points[n-1][0])return points[n-1][1]
    let i=1
    while(points[i][0]<x)i++
    const [x0,y0]=points[i-1],[x1,y1]=points[i],h=x1-x0,t=(x-x0)/h,u=1-t
    return y0*u*u*(1+2*t)+y1*t*t*(3-2*t)+h*t*u*(tangent[i-1]*u-tangent[i]*t)
  }
}

// The lid lines of the published face, seen from the front, corner to corner.
const published={
  upper:curve([[18.85,.95],[19.6,1.75],[20.5,2.55],[21.4,3.05],[22,3.5],[22.9,4.2],[24,4.9],[25.4,5.6],[26.9,6.3],[28.8,6.8],[30.8,7],[33,7],[34.7,6.7],
    [36.5,6.2],[38.1,5.7],[39.3,5.3],[40.5,4.5],[41.6,3.6],[42.5,2.8],[43.2,2.2],[43.6,1.5]]),
  lower:curve([[18.85,.9],[19.3,.3],[20,.12],[21,.3],[21.8,.55],[22.8,.4],[23.7,.2],[24.9,-.1],[26.5,-.5],[28.4,-.8],[30.5,-1],[32.7,-1.1],[34.8,-1],
    [36.7,-.8],[38.6,-.4],[40.1,0],[41.4,.4],[42.3,.7],[43,1.1],[43.6,1.45]])
}
// The same lines on an average adult: 28 mm from corner to corner, 34 mm between the
// inner corners and 9.7 mm open, with the outer corner a little higher.
const inner=17,outer=44.9
const adult={
  slide:[[8,8],[13,12.6],[18.85,inner],[21.1,21.2],[24,24.2],[31,31],[36.5,37.1],[40.5,41.6],[43.6,outer],[45.4,46.8],[56,56]],
  upper:[[inner,.9],[18.2,1.9],[19.7,3],[21.2,4.05],[23,5.3],[25,6.5],[27.5,7.55],[30.5,8.1],[33.5,8.05],[36.5,7.45],[39.5,6.3],[42,4.85],[43.7,3.65],[outer,2.65]],
  lower:[[inner,.85],[18,.35],[19.5,.05],[21.2,-.05],[23,-.25],[25,-.6],[27.5,-1.1],[30.5,-1.5],[33.5,-1.7],[36.5,-1.55],[39.5,-.85],[42,.3],[43.7,1.5],[outer,2.5]]
}
// The lids are told ring by ring on the published mesh, whose rings run all round the
// eye. plate is how much of the upper lid shows below its fold, at each row of vertices
// from the nose outwards; share is how far a row takes the modelled shape.
const plate=[.8,1.7,2.4,2.9,3.2,3.35,3.4,3.4,3.35,3.2,3,2.7,2.3,1.9,1.5]
const share={upper:[.25,.6,.9,1,1,1,1,1,1,1,1,1,.9,.6,.25],lower:[.2,.5,.8,1,1,1,1,1,1,1,.8,.55,.3,.1,0]}
const last=plate.length-1

// How the eyes of people differ from the average, all 0 there. width, height, lower and
// tilt are millimetres: the span between the corners, the lift of the upper lid, the
// drop of the lower one and the rise of the outer corner. show is the change of the lid
// plate as a fraction, fold the fullness above it in millimetres, hood from 0 to 1 how
// far that skin hangs over the outer half, corner from 0 to 1 how far a fold covers the
// inner corner.
const average={width:0,height:0,lower:0,tilt:0,show:0,fold:0,hood:0,corner:0}

export function eyeForm(centre,person){
  const {width,height,lower:drop,tilt,show,fold,hood,corner:cover}={...average,...person}
  const from=([x,y,z])=>[x-centre[0],y-centre[1],z-centre[2]],radius=p=>Math.hypot(...from(p))
  // Moves a point to another distance from the middle of the eyeball.
  const lift=(p,by)=>{
    const d=from(p),r=Math.hypot(...d)
    return p.map((v,c)=>v+by*d[c]/r)
  }

  const nasal=inner-.4*width+1.7*cover,temporal=outer+.6*width
  // Between the corners a wider eye spreads about its middle.
  const spread=x=>x<=inner?nasal+(x-inner):x>=outer?temporal+(x-outer):x<31?lerp(nasal,31,(x-inner)/(31-inner)):lerp(31,temporal,(x-31)/(outer-31))
  const rise=x=>tilt*(x>31?(x-31)/(outer-31):.3*(x-31)/(31-inner))-.45*cover*bell((x-inner)/4)
  const line=(row,by)=>curve(row.map(([x,y])=>[spread(x),y+rise(x)+by(x)]))
  const slide=curve(adult.slide.map(([x,to])=>[x,x>13&&x<50?spread(to):to]))
  const upper=line(adult.upper,x=>height*bell((x-31)/9.5)-1.1*cover*bell((x-21)/3.4)),lower=line(adult.lower,x=>-drop*bell((x-33)/9.5))

  // Carries any point near the eye from the published opening to the new one.
  function carry([x,y,z]){
    if(x<8||x>56||y<-16||y>24||z<centre[2]-14)return [x,y,z]
    const top=published.upper(x),low=published.lower(x)
    const far=smooth(17,0,Math.max(y-top,low-y,0))
    const x1=x+far*(slide(x)-x)
    const beside=x<18.85?smooth(9,17.5,x):smooth(56,45,x)
    const up=(upper(x1)-top)*beside,down=(lower(x1)-low)*beside
    const move=y>=top?up*smooth(13,0,y-top):y<=low?down*smooth(11,0,low-y):lerp(down,up,(y-low)/(top-low))
    const y1=y+move
    // Skin on the eyeball keeps its distance from it. By the nose it leaves the eyeball,
    // towards the temple it falls back evenly.
    const [a,b,c]=from([x,y,z]),r=Math.hypot(a,b,c),[a1,b1]=from([x1,y1,z])
    const on=smooth(21,17.6,r)*smooth(20.8,23.5,x1)*smooth(0,4,c)
    const round=Math.sqrt(Math.max(1,r*r-a1*a1-b1*b1)),c1=lerp(round,c-.85*(a1-a),smooth(9.5,13,a1))
    // The fold over an inner corner stands in front of it.
    const web=.9*cover*bell((x-19.3)/2.2)*bell((y-3.4)/2.8)*smooth(123.8,124.8,z)
    return [x1,y1,z+on*(c1-c)+web]
  }

  // The upper lid of one column of vertices, lashes first: a plate that lies on the
  // eyeball, the crease above it and the skin that rolls over the crease.
  function upperLid(points,column){
    const outside=smooth(.5*last,.95*last,column),w=share.upper[column],[lash]=points,base=radius(lash)
    const open=plate[column]*Math.max(.12,(1+show)*(1-.62*hood*outside)*(1-.5*cover*smooth(.4*last,0,column))),full=(fold+.7*hood*outside)*smooth(-.8,2.4,column)*smooth(last+.8,last-2.4,column)
    const heights=points.map(p=>p[1]-lash[1])
    // The column at a height above the lashes, along the skin as it was.
    const along=h=>{
      let k=1
      while(k<points.length-1&&heights[k]<h)k++
      const t=(h-heights[k-1])/(heights[k]-heights[k-1])
      return points[k].map((v,c)=>lerp(points[k-1][c],v,t))
    }
    const on=(h,r)=>{const p=along(h);return lift(p,r-radius(p))}
    const push=.97*open-heights[5]
    const goal=points.map((p,k)=>{
      if(!k)return p
      if(k<5)return on(open*[0,.2,.5,.8,1][k],base+[0,.3,.35,.3,.05][k])
      const q=along(heights[k]+push*([,,,,,1,.9,.65,.38,.15][k]??0)),r=radius(q)
      return lift(q,k===5?.45*(base+.2-r)+.4*full:k===6?-.1+.8*full:k===7?.15+full:k===8?.7*full:0)
    })
    return points.map((p,k)=>p.map((v,c)=>lerp(v,goal[k][c],w)))
  }
  // The crease stays as a shallow line on a lid that is shut.
  const shutUpper=(points,column)=>points.map((p,k)=>lift(p,share.upper[column]*([0,-.1,-.15,-.2,-.1,-.65,-.05,.1][k]??0)))
  const lowerLid=(points,column)=>points.map((p,k)=>lift(p,share.lower[column]*([0,.1,.15,0,-.3,-.2][k]??0)))
  // The pink flesh in the corner by the nose: a small round body, then a groove and the
  // fold that lies against the eyeball. inside is how far a point belongs to it.
  function flesh([x,y,z],inside){
    const at=nasal+.6*(21.2-nasal-4.2)
    const body=.8*bell(Math.hypot((x-at-2)/1.25,(y-1)/.95)),groove=-.3*bell((x-20.45)/.38),rim=.2*bell((x-21)/.35)
    return [x,y,z+inside*(body+groove+rim)]
  }
  return {carry,upperLid,shutUpper,lowerLid,flesh}
}
// How far a point of the published face belongs to the flesh in the inner corner.
export const fleshShare=([x,y,z])=>x>18.7&&x<21.7&&y>.2?smooth(124.4,123.7,z)*smooth(18.7,19.1,x):0
export const nearEye=([x,y,z])=>x>8&&x<56&&y>-16&&y<24&&z>98
