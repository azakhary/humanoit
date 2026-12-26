// Lips that never pass through each other.
import {smooth} from '../../math/mesh.js'
import {sat} from '../../portrait/surface.js'
import {channelIndex,sides} from './channels.js'
import {lipLine} from './chart.js'
import {layout} from './layout.js'
import {contact} from './places.js'

export function createLips({ref,place,pair,aboveLips}){
  const lips=(()=>{
    const both=(row,h)=>row.map(h?pair:place)
    const columns=sides.flatMap((side,h)=>contact.upper.map((_,k)=>({
      upper:both(contact.upper,h)[k],lower:both(contact.lower,h)[k],side:h,at:k/(contact.upper.length-1)})))
    const line=columns.map((c,k)=>[ref[3*c.upper],k]).sort((a,b)=>a[0]-b[0])
    const reach=9,members=[]
    for(let i=0;i<layout.head;i++){
      const x=ref[3*i],y=ref[3*i+1],z=ref[3*i+2]
      if(Math.abs(x)>34||z<96||y<-90||y>-44)continue
      const up=aboveLips(i)
      const d=Math.max(0,Math.abs(y-lipLine(Math.abs(x)))-1.5)
      const w=smooth(reach,0,d)*smooth(34,25,Math.abs(x))*smooth(96,108,z+.02*x*x)
      if(w<.002)continue
      let k=1
      while(k<line.length-1&&line[k][0]<x)k++
      const t=sat((x-line[k-1][0])/Math.max(1e-6,line[k][0]-line[k-1][0]))
      members.push({i,up,w,a:line[k-1][1],b:line[k][1],t})
    }
    return {columns,members,order:line.map(([,k])=>k),shift:new Float64Array(columns.length),rise:new Float64Array(columns.length),eased:new Float64Array(columns.length)}
  })()
  const gapAt=(p,{upper,lower})=>p[3*upper+1]-p[3*lower+1]
  return function closeLips(neutral,out,raw,seal,open){
    const {columns,members,shift,rise}=lips,together=sat(raw[channelIndex.mouthLipsTogether])
    let any=false
    for(const [n,column] of columns.entries()){
      const side=sides[column.side],hold=phase=>sat(raw[channelIndex['mouthLipsSticky'+side+'Ph'+phase]])
      const third=column.at*3,sticky=Math.max(hold(1)*smooth(1.6,2.6,third),hold(2)*smooth(.6,1.6,third),hold(3)*smooth(-.4,.6,third))
      const shut=Math.max(together,seal*.94,sticky)
      const least=gapAt(neutral,column),gap=gapAt(out,column)
      // The lips already join at the corner.
      const goal=Math.max(least,gap+(least-gap)*shut)*smooth(1,.8,column.at)+gap*smooth(.8,1,column.at)
      shift[n]=(gap-goal)/2
      // An opening jaw takes the lower teeth down with it. Towards the corner the lip
      // stays up in front of them, so the opening ends in a rounded corner.
      rise[n]=Math.min(.0022,.32*sat(3*open)*smooth(.25,.75,column.at)*smooth(1,.84,column.at)*Math.max(0,goal-least))
      if(Math.abs(shift[n])>1e-6||rise[n]>1e-6)any=true
    }
    if(!any)return
    lips.eased.set(shift)
    lips.order.forEach((n,k)=>{
      const a=lips.order[Math.max(0,k-1)],b=lips.order[Math.min(lips.order.length-1,k+1)]
      shift[n]=.25*lips.eased[a]+.5*lips.eased[n]+.25*lips.eased[b]
    })
    for(const {i,up,w,a,b,t} of members){
      const d=shift[a]*(1-t)+shift[b]*t
      out[3*i+1]+=up?-w*d:w*(d+rise[a]*(1-t)+rise[b]*t)
    }
  }
}
