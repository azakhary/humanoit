// The face of a person as the solver sees it: how far each shape, eye and expression
// moves some vertices of the head, and where they really go. Positions are metres on
// the resting body.
import {Vector3} from 'three'
import {eyeNames,shapeCount} from './person.js'

// Actions of a face a photo can show. The rest are styles of a mouth, which belong to
// the person, are hidden behind the lips or repeat a part of one of these.
const both=name=>[name+'L',name+'R']
const shownChannels=[
  ...['browRaiseIn','browRaiseOuter','browDown','browLateral','eyeBlink','eyeWiden','eyeSquintInner','eyeCheekRaise',
    'eyeLookLeft','eyeLookRight','eyeLookDown','eyeLookUp','noseWrinkle','mouthCornerPull','mouthDimple','mouthCornerDepress','mouthStretch',
    'mouthUpperLipRaise','mouthLowerLipDepress','mouthLipsPurseU','mouthLipsPurseD','mouthFunnelU','mouthFunnelD','mouthLipsRollInU','mouthLipsRollInD',
    'mouthLipsPress','mouthLipsTighten','mouthCheekBlow'].flatMap(both),
  'jawOpen','jawLeft','jawRight','jawFwd','jawChinRaiseD','jawChinRaiseU','mouthLeft','mouthRight'
]

export function createLikeness({db,expression,published,layout,joints}){
  const {head:H,joints:J,left,right,count}=layout,local=new Map(Array.from(published,(id,i)=>[id,i]))
  const channels=shownChannels.map(name=>expression.index[name])
  const eyeOf=i=>i>=left?i<right?0:1:-1
  const mask=i=>i<H?db.mask[i]:1

  // Positions of the whole head with this person's face on a resting body. base holds
  // the unshaped head there.
  function neutral(base,person){
    const moved=db.person(person),out=new Float32Array(3*count)
    for(let i=0;i<count;i++){
      const w=.01*mask(i)
      for(let c=0;c<3;c++)out[3*i+c]=base[3*i+c]+w*moved[3*(J+i)+c]
    }
    const shift=[joints.eyeLeft,joints.eyeRight].map(j=>[0,1,2].map(c=>.01*moved[3*j+c]))
    return {positions:out,shift}
  }

  // Marks on the chosen vertices, in published numbers, with the ways they can move. aside
  // tells how far beside its vertex each lies, in metres, and lean the marks on a lid that
  // lie some way towards one on the other lid, as [mark, other, share].
  function points(ids,{aside,lean=[]}={}){
    const at=ids.map(id=>local.get(id)),n=at.length
    if(at.some(i=>i===undefined))throw Error('A landmark lies off the GNM head.')
    const leaning=moved=>{
      const out=moved.slice()
      for(const [k,other,share] of lean)for(let c=0;c<3;c++)out[3*k+c]+=share*(moved[3*other+c]-moved[3*k+c])
      return out
    }
    const pick=moved=>leaning(Float64Array.from({length:3*n},(_,k)=>{const i=at[Math.floor(k/3)];return .01*mask(i)*moved[3*(J+i)+k%3]}))
    const unit=(length,k,v=1)=>{const out=new Float64Array(length);out[k]=v;return out}
    const shape=Array.from({length:shapeCount},(_,k)=>pick(db.person({shape:unit(shapeCount,k),eyes:{}})))
    const row=new Map(at.map((i,k)=>[i,k]))
    const reach=db.places().map(({ids,weights})=>{
      const out=new Map()
      ids.forEach((i,k)=>{if(row.has(i))out.set(row.get(i),.001*db.mask[i]*weights[k])})
      const plain=k=>out.get(k)??0,moved=lean.map(([k,other,share])=>[k,plain(k)+share*(plain(other)-plain(k))])
      for(const [k,w] of moved)if(w)out.set(k,w)
      return [...out]
    })
    const fields=channels.map((n,k)=>{
      const {ids,rows}=expression.fields[n],out=shownChannels[k].startsWith('eyeLook')?gaze(n):new Float64Array(3*at.length)
      ids.forEach((i,k)=>{const at=row.get(i);if(at!==undefined)for(let c=0;c<3;c++)out[3*at+c]=rows[3*k+c]})
      return leaning(out)
    })
    // How a look moves the marks on the eyeballs, which turn as a whole.
    function gaze(n){
      const step=.1,raw=new Float32Array(db.raw.length),mean=i=>new Vector3().fromArray(db.template,3*i).multiplyScalar(.01)
      raw[n]=step
      const {eyes}=expression.pose(Float32Array.from(db.template.subarray(3*J),v=>.01*v),raw)
      return Float64Array.from(at.flatMap(i=>{
        const eye=eyeOf(i)
        if(eye<0)return [0,0,0]
        const arm=mean(J+i).sub(mean([joints.eyeLeft,joints.eyeRight][eye]))
        return arm.clone().applyQuaternion(eyes[eye]).sub(arm).multiplyScalar(1/step).toArray()
      }))
    }
    // Differences of the eye form, one step up and down.
    function eyes(now){
      const h=.05
      return eyeNames.map(name=>{
        const [a,b]=[h,-h].map(d=>pick(db.person({shape:[],eyes:{...now,[name]:(now[name]??0)+d}})))
        return a.map((v,k)=>(v-b[k])/(2*h))
      })
    }
    const v=new Vector3(),centre=new Vector3()
    // Where the vertices lie on this person with these channels, with the lips held
    // together or not, and the marks beside them. eyeAt holds the centres of the unshaped eyes.
    function place(base,eyeAt,person,values,sealed=false,marks=true){
      const {positions,shift}=neutral(base,person),raw=new Float32Array(db.raw.length)
      channels.forEach((n,k)=>{raw[n]=values[k]})
      raw[expression.index.mouthLipsTogether]=+sealed
      const posed=expression.pose(positions,raw),out=new Float64Array(3*n)
      at.forEach((i,k)=>{
        v.fromArray(posed.positions,3*i)
        const eye=eyeOf(i)
        if(eye>=0){
          centre.fromArray(eyeAt[eye].map((x,c)=>x+shift[eye][c]))
          v.sub(centre).applyQuaternion(posed.eyes[eye]).add(centre)
        }
        v.toArray(out,3*k)
      })
      if(!marks)return out
      return aside?leaning(out).map((v,k)=>v+aside[k]):leaning(out)
    }
    return {count:n,shape,fields,reach,eyes,place,eyeOf:at.map(eyeOf),local:at}
  }
  // The skin that can settle on a scan, and its vertices of the head.
  let shown
  const surface=()=>shown??={skin:db.shown,points:points(db.shown.map(i=>published[i]))}
  return {points,surface,neutral,channels:shownChannels}
}
