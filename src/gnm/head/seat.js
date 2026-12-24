// How the head sits on the body: its size, and the length and width of the neck
// below it. The skull and jaw move as one piece and ease into the neck, the
// shoulder line stays. src/survey/correct.js holds the same field for MetaHuman.
import {smooth} from '../../math/mesh.js'
import {neckFitControls} from '../../survey/neck.js'

const limits=Object.fromEntries(neckFitControls.map(({id,min,max})=>[id,v=>Math.max(min,Math.min(max,Number(v)||0))]))

// anchor is the resting neutral body in metres, place carries millimetres with
// height relative to 1.6 m to the reference frame. pivot is the joint of the head.
export function createSeat(anchor,joints,place,pivot){
  function field(points,isJoint){
    const ids=[],rows=[]
    for(let i=0;i<points.length;i+=3){
      if(points[i+1]<1.3||Math.abs(points[i])>.2)continue
      const p=place([1000*points[i],1000*points[i+1]-1600,1000*points[i+2]])
      const lateral=Math.abs(p[0])*.001,y=1.6+.001*p[1],z=.001*p[2],front=smooth(-.052,.06,z)
      const seat=smooth(1.427-.042*front,1.568-.078*front,y)*smooth(.143,.102,lateral)
      const width=isJoint?0:smooth(1.405-.032*front,1.484-.034*front,y)*smooth(1.544,1.468,y)*
        smooth(.117,.054,lateral)*smooth(.06,.02,z)
      if(seat>0||width>0){ids.push(i);rows.push(seat,width,p[2]-4)}
    }
    return {ids,rows}
  }
  const skin=field(anchor,false),bones=field(joints,true)
  function move(array,{ids,rows},scale,length,width,centre){
    ids.forEach((i,k)=>{
      const seat=rows[3*k],w=.01*width*rows[3*k+1],grow=(scale-1)*seat
      array[i]+=grow*(array[i]-centre[0])+w*array[i]
      array[i+1]+=grow*(array[i+1]-centre[1])+.001*length*seat
      array[i+2]+=grow*(array[i+2]-centre[2])+.0005*w*rows[3*k+2]
    })
  }
  return (positions,joints,scale,fit)=>{
    const length=limits.length(fit?.length),width=limits.width(fit?.width)
    if(scale===1&&!length&&!width)return
    const centre=[0,1,2].map(c=>joints[3*pivot+c])
    move(positions,skin,scale,length,width,centre)
    move(joints,bones,scale,length,width,centre)
  }
}
