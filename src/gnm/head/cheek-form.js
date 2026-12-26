// The shape of the cheek. The published face is an average of many people, in which
// the cheekbone, the hollow below it and the fold beside the nose blur into one round
// surface. Its smile raises that surface without folding it, and lifts the middle of the
// mouth almost as far as the corners, which squeezes the skin below into ridges.
// Positions are millimetres on the left half, with height relative to 1.6 m.
import {normals,smooth} from '../../math/mesh.js'
import {groupVertices} from '../format.js'
import {bell} from './eye-form.js'
import {writeRow} from './open-eyes.js'

// The fold runs from above the wing of the nose, past the corner of the mouth.
const fold=[[16.5,-31],[20.5,-38],[25,-46],[29.5,-54.5],[33.5,-63.5],[36,-73]]
// Where a point lies along the fold, 0 to 1, and how far beside it, outwards positive.
function beside(x,y){
  let best=Infinity,along=0,off=0
  for(let k=1;k<fold.length;k++){
    const [ax,ay]=fold[k-1],[bx,by]=fold[k],dx=bx-ax,dy=by-ay,length=Math.hypot(dx,dy)
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(length*length))),d=Math.hypot(x-ax-t*dx,y-ay-t*dy)
    if(d<best){best=d;along=(k-1+t)/(fold.length-1);off=((x-ax)*-dy+(y-ay)*dx)/length>0?d:-d}
  }
  return [along,off]
}
// Millimetres outwards along the skin.
const crease=(off,depth,pad)=>-depth*bell(off/3)+pad*bell((off-7.5)/5.5)
function atRest(x,y){
  const [along,off]=beside(x,y),line=smooth(-.05,.2,along)*smooth(.95,.45,along)
  const bone=bell((y+22-.1*(x-45))/9)*smooth(27,42,x)*smooth(74,60,x),hollow=bell((x-50)/12)*bell((y+52)/12)
  return line*crease(off,.75,.5)+.9*bone-1.2*hollow
}
function smiling(x,y){
  const [along,off]=beside(x,y),line=smooth(-.05,.2,along)*smooth(1,.72,along)
  return line*crease(off,2,1.7)+1.9*bell((x-39)/14)*bell((y+30)/12)
}
// Both sides lift the middle of the mouth, which together leaves its line straight. This
// share of the lift, and of the pull back towards the teeth, stays, so that the corners
// rise above the middle.
const lifted=(x,y)=>1-.72*smooth(21,3,x)*smooth(-44,-54,y)*smooth(-118,-100,y)

// Changes data in place, as openEyes does.
export function shapeCheeks(data){
  const {template,action,actionScales,actionNames,actionStart:start,mirror}=data
  const count=action.length/3/actionNames.length
  const lining=new Set(['mouth_sock','eye_sockets','upper_lip'].flatMap(name=>groupVertices(data,name)))
  const normal=normals(template,data.triangles),here=new Map()
  for(let i=start;i<start+count;i++){
    const [x,y,z]=[1000*template[3*i],1000*template[3*i+1]-1600,1000*template[3*i+2]]
    if(x>-.5&&x<80&&y>-112&&y<4&&z>70&&normal[3*i+2]>.05)here.set(i,[x,y])
  }
  const along=(i,by)=>[0,1,2].map(c=>by*normal[3*i+c])
  for(const [name,amount] of [['lip_corner_puller',1],['upper_lip_raiser',.45]]){
    const a=actionNames.indexOf(name+'_l'),b=actionNames.indexOf(name+'_r'),scale=actionScales[a]
    const row=i=>[0,1,2].map(c=>scale*action[3*(a*count+i-start)+c])
    const moved=new Map([...here.keys()].map(i=>[i,row(i)]))
    if(amount===1)for(let i=start;i<start+count;i++){
      const x=Math.abs(1000*template[3*i]),y=1000*template[3*i+1]-1600,keep=lifted(x,y)
      if(keep<1){const d=moved.get(i)??row(i);moved.set(i,[d[0],keep*d[1],keep*d[2]])}
    }
    const ids=[...moved.keys()],values=ids.flatMap(i=>{
      const push=lining.has(i)||!here.has(i)?0:.001*amount*smiling(...here.get(i))
      return moved.get(i).map((v,c)=>v+along(i,push)[c])
    })
    writeRow(action,actionScales,a,3*count,ids.map(i=>i-start),values)
    writeRow(action,actionScales,b,3*count,ids.map(i=>mirror[i]-start),values.map((v,k)=>k%3?v:-v))
  }
  for(const [i,[x,y]] of here)if(!lining.has(i)){
    const d=along(i,.001*atRest(x,y)),pair=mirror[i]
    d.forEach((v,c)=>{template[3*i+c]+=v;if(pair!==i)template[3*pair+c]+=c?v:-v})
  }
  return data
}
