// The surface landmarks that Humanoit's standing survey is measured between, on the neutral
// GNM body. The publisher names none of them. Their heights are the mean shares of stature in
// the survey itself, and the outline of the body at that height gives the place.
import {surveyTargets} from '../survey/targets.js'
import {bodyPlaces} from '../head/places.js'
import {lookup} from './head/landmarks.js'

export function bodyLandmarks({positions:p,joints,jointNames,limbs,tips,sites}){
  const targets=surveyTargets()
  const joint=name=>joints.subarray(3*jointNames.indexOf(name),3*jointNames.indexOf(name)+3)
  // The vertex that lies furthest along a direction among those that pass.
  const furthest=([x,y,z],pass)=>{
    let best=-1,far=-Infinity
    for(let i=0,k=0;k<p.length;i++,k+=3){
      const d=x*p[k]+y*p[k+1]+z*p[k+2]
      if(d>far&&pass(p[k],p[k+1],p[k+2],i)){far=d;best=i}
    }
    return best
  }
  const stature=p[3*furthest([0,1,0],()=>true)+1],level=id=>targets[id]/targets[12]*stature
  const near=(name,reach)=>{
    const [x,y,z]=joint(name)
    return (a,b,c)=>Math.hypot(a-x,b-y,c-z)<reach
  }
  const ring=(direction,height,pass=()=>true)=>furthest(direction,(x,y,z,i)=>!limbs[i]&&Math.abs(y-height)<.009&&pass(x,y,z))
  const pair=(side,front,height)=>[1,-1].map(sign=>ring([sign*side,0,front],height,x=>sign*x>0))
  const midline=height=>ring([0,0,1],height,x=>Math.abs(x)<.012)
  const left=x=>x>0
  const acromion=side=>{
    const [x,,z]=joint('upperarm_'+side)
    return furthest([0,1,0],(a,_,c)=>Math.hypot(a-x,c-z)<.018)
  }
  const [wx,wy,wz]=joint('hand_l'),thumb=joint('thumb_02_l')
  // Three strips down the back, from the nape to between the shoulder blades.
  const nape=joint('neck_02')[1],blades=joint('spine_04')[1]
  const back=[0,.02,-.02].map(at=>Array.from({length:11},(_,i)=>
    ring([0,0,-1],nape+(blades-nape)*i/10,x=>Math.abs(x-at)<.012)))
  // The upper edge of the trapezius, from the neck out towards the acromion.
  const trapezius=['l','r'].map(side=>{
    const [x,,z]=joint('upperarm_'+side)
    return [.45,.65,.85].map(share=>furthest([0,1,0],(a,b,c)=>b<nape&&Math.hypot(a-share*x,c-z)<.012))
  })
  const crest=pair(1,0,level(73)),rib=pair(1,0,2*level(106)-level(73)),spine=pair(.6,.8,level(16))
  return {
    acromion:['l','r'].map(acromion),elbow:furthest([0,-.3,-1],near('lowerarm_l',.055)),
    stylion:furthest([thumb[0]-wx,thumb[1]-wy,thumb[2]-wz],near('hand_l',.045)),
    fingertip:furthest([.55,-.8,0],near('middle_03_l',.05)),
    crest,rib,spine,back,trapezius,bust:tips,thighTop:furthest([0,-1,0],(x,y)=>Math.abs(x)<.006&&y>.4*stature&&y<.52*stature),
    symphysis:midline(level(94)),suprasternal:midline(level(93)),trochanter:ring([1,0,0],level(100)),
    knee:ring([1,0,0],level(87)),innerAnkle:ring([-1,0,0],level(90),left),outerAnkle:ring([1,0,0],level(88)),
    surveyGlabella:sites.glabella,underChin:sites.underChin
  }
}

// The vertices at the places of src/head/places.js.
export function bodyLookup(landmarks,{sites,offset}){
  // The profile of a neck ends at the point of this chin, not under it.
  const face={noseTip:sites.noseTip,chinBase:sites.chinPoint,upperLipSeal:sites.upperLipSeal,upperLid:sites.upperLid}
  const own=new Map(Object.entries(bodyPlaces).flatMap(([name,ids])=>{
    const at=[landmarks[name]??offset+face[name]].flat(2)
    return [ids].flat(2).map((id,i)=>[id,at[i]])
  }))
  return lookup(own,'GNM')
}
