// What each expression channel does to the skin of the GNM head: mixes of the published actions
// and a few fields that the publisher has no action for.
import {smooth} from '../../math/mesh.js'
import {groupVertices} from '../format.js'
import {channelActions,channelIndex,channels,sides} from './channels.js'
import {bell as unit} from './eye-form.js'
import {lipLine} from './chart.js'
import {layout,published} from './layout.js'

const H=layout.head
export const bell=(d,r)=>unit(d/r)

export function createFields(db,data){
  const {actionNames,actionStart,action,actionScales,mirror}=data
  const count=action.length/3/actionNames.length
  const local=new Int32Array(data.template.length/3).fill(-1)
  published.forEach((id,i)=>{local[id]=i})
  // The vertex of the head at a published one, and the one across.
  const place=id=>local[id],pair=id=>local[mirror[id]]
  // The template in metres, and in millimetres of the reference face.
  const base=new Float32Array(3*layout.count)
  published.forEach((id,i)=>base.set(data.template.subarray(3*id,3*id+3),3*i))
  const ref=Float32Array.from({length:3*layout.count},(_,k)=>k%3===1?db.charted[k]*10-1600:db.charted[k]*10)

  // A field holds the vertices it moves and three metres for each. This one is a published action.
  function publishedAction(name){
    const a=actionNames.indexOf(name)
    if(a<0)throw Error('This GNM body has no expression '+name+'. Install it again.')
    const start=3*a*count,scale=actionScales[a],ids=[],rows=[]
    for(let k=0;k<count;k++){
      const i=local[actionStart+k]
      if(i<0)continue
      const d=[0,1,2].map(c=>action[start+3*k+c]*scale)
      if(Math.abs(d[0])+Math.abs(d[1])+Math.abs(d[2])<4e-5)continue
      ids.push(i);rows.push(...d)
    }
    return {ids,rows}
  }
  // Around the corner of the mouth, and the outer half of one lip.
  const corner=(x,y,z)=>bell(x-27,13)*bell(y+64,14)*smooth(80,104,z)
  const red=(x,y,z,i,upper)=>{
    const d=(upper?1:-1)*(y-lipLine(x)),side=upper?!lowerLip.has(i):!upperLip.has(i)
    return side?smooth(.8,5,d)*smooth(15,7,d)*smooth(30,17,x)*smooth(96,110,z):0
  }
  const drawn={
    nostrilFlare(x,y,z){
      const w=bell(x-17,7)*bell(y+33,8)*bell(z-120,13)
      return [.0026*w,.0004*w,-.0002*w]
    },
    mouthUp:(x,y,z)=>[0,.0035*bell(x,34)*bell(y+62,17)*smooth(85,110,z),0],
    mouthCornerUp:(x,y,z)=>[0,.0046*corner(x,y,z),-.0006*corner(x,y,z)],
    mouthCornerDown:(x,y,z)=>[0,-.0046*corner(x,y,z),0],
    mouthCornerWide:(x,y,z)=>[.0045*corner(x,y,z),0,-.0016*corner(x,y,z)],
    mouthCornerNarrow:(x,y,z)=>[-.0045*corner(x,y,z),0,.0014*corner(x,y,z)],
    mouthLipsThinU:(x,y,z,i)=>[0,-.0021*red(x,y,z,i,true),-.0012*red(x,y,z,i,true)],
    mouthLipsThickU:(x,y,z,i)=>[0,.0021*red(x,y,z,i,true),.0016*red(x,y,z,i,true)],
    mouthLipsThinD:(x,y,z,i)=>[0,.0023*red(x,y,z,i,false),-.0012*red(x,y,z,i,false)],
    mouthLipsThickD:(x,y,z,i)=>[0,-.0023*red(x,y,z,i,false),.0016*red(x,y,z,i,false)],
    mouthUpperLipRollOut:(x,y,z,i)=>[0,.0013*red(x,y,z,i,true),.0021*red(x,y,z,i,true)],
    browGather(x,y,z){
      const w=smooth(3,13,x)*smooth(66,34,x)*bell(y-24,11)*smooth(60,90,z)
      return [-.0042*w,0,.0008*w]
    }
  }
  function field(name){
    const sided=/_[lr]$/.test(name),shape=drawn[sided?name.slice(0,-2):name],only=name.endsWith('_r')?-1:1
    if(!shape)return publishedAction(name)
    const ids=[],rows=[]
    for(let i=0;i<H;i++){
      const sign=sided?only:Math.sign(ref[3*i])||1
      const d=shape(sign*ref[3*i],ref[3*i+1],ref[3*i+2],i)
      if(Math.hypot(...d)<2e-5)continue
      ids.push(i);rows.push(sign*d[0],d[1],d[2])
    }
    return {ids,rows}
  }
  function share(part,i){
    if(!part)return 1
    const x=Math.abs(ref[3*i]),y=ref[3*i+1]
    const above=y>-25?smooth(4,9,y):upperLip.has(i)?1:lowerLip.has(i)?0:smooth(-5,5,y-lipLine(x))
    return part==='upper'?above:1-above
  }
  const group=name=>new Set(groupVertices(data,name).map(id=>local[id]).filter(i=>i>=0))
  const upperLip=group('upper_lip'),lowerLip=group('lower_lip')
  // The skin that carries a brow slides over the bone almost in one piece. The published
  // raise moves its lower edge half as far as its upper one, which makes the hair on it
  // taller. From above the fold of the lid to the forehead, read the movement higher up.
  function inOnePiece({ids,rows},sign){
    const at=[],out=rows.slice()
    ids.forEach((i,k)=>{
      const x=sign*ref[3*i],y=ref[3*i+1]
      if(i<H&&x>-4&&x<74&&y>8&&y<54&&ref[3*i+2]>75)at.push([x,y,3*k])
    })
    const read=(x,y)=>{
      const sum=[0,0,0]
      let total=0
      for(const [a,b,k] of at){
        const d=(a-x)**2+(b-y)**2
        if(d>36)continue
        const w=Math.exp(-d/4)
        total+=w
        for(let c=0;c<3;c++)sum[c]+=w*rows[k+c]
      }
      return sum.map(v=>v/total)
    }
    for(const [x,y,k] of at){
      const rise=5.5*smooth(4,12,x)*smooth(66,56,x)*smooth(17,23,y)*smooth(42,30,y)
      if(!rise)continue
      const own=read(x,y),above=read(x,y+rise)
      for(let c=0;c<3;c++)out[k+c]+=above[c]-own[c]
    }
    return {ids,rows:out}
  }
  const summed=channels.map(name=>{
    const sum=new Map()
    for(const [actionName,amount,part] of channelActions[name]){
      const {ids,rows}=field(actionName)
      ids.forEach((i,k)=>{
        const w=amount*share(part,i),d=sum.get(i)??[0,0,0]
        if(!w)return
        for(let c=0;c<3;c++)d[c]+=w*rows[3*k+c]
        sum.set(i,d)
      })
    }
    return {ids:Uint32Array.from(sum.keys()),rows:Float32Array.from([...sum.values()].flat())}
  })
  const fields=summed.map((field,n)=>channels[n].startsWith('browRaise')?inOnePiece(field,channels[n].endsWith('L')?1:-1):field)
  function add(out,field,w){
    const {ids,rows}=field
    for(let k=0;k<ids.length;k++){
      const i=3*ids[k]
      out[i]+=w*rows[3*k];out[i+1]+=w*rows[3*k+1];out[i+2]+=w*rows[3*k+2]
    }
  }
  // The resting brow follows a signed fraction of the same actions.
  function browRest(delta,anatomy,joints){
    const drivers=[['browInnerY','browRaiseIn',.6],['browOuterY','browRaiseOuter',.6],['browPeakY','browDown',-.55],['browSpan','browLateral',-.8]]
    let out=delta
    sides.forEach((side,h)=>{
      const values=anatomy?.[h?'right':'left']
      for(const [key,channel,gain] of drivers){
        const amount=gain*Math.max(-1,Math.min(1,(values?.[key]||0)*.01))
        if(!amount)continue
        if(out===delta)out=delta.slice()
        const {ids,rows}=summed[channelIndex[channel+side]]
        ids.forEach((i,k)=>{
          if(i>=H)return
          const w=100*amount*smooth(12,21,ref[3*i+1])
          for(let c=0;c<3;c++)out[3*(joints+i)+c]+=w*rows[3*k+c]
        })
      }
    })
    return out
  }
  // Whether a vertex lies on the upper lip or above the line where the lips meet.
  const aboveLips=i=>upperLip.has(i)||!lowerLip.has(i)&&ref[3*i+1]>lipLine(Math.abs(ref[3*i]))
  return {place,pair,base,ref,fields,add,share,aboveLips,browRest}
}
