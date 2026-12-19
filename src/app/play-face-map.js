// MediaPipe scores are performer-relative, not screen-relative. Only use
// native controls that exist on this identity; never alter authored morphs.
const sat=v=>Number.isFinite(v)?Math.min(1,Math.max(0,v)):0
const sided={eyeBlink:'eyeBlink',eyeWide:'eyeWiden',eyeSquint:'eyeSquintInner',browDown:'browDown',browOuterUp:'browRaiseOuter',mouthSmile:'mouthCornerPull',mouthFrown:'mouthCornerDepress',mouthDimple:'mouthDimple',mouthStretch:'mouthStretch',mouthUpperUp:'mouthUpperLipRaise',mouthLowerDown:'mouthLowerLipDepress',noseSneer:'noseWrinkle',cheekSquint:'eyeCheekRaise'}
const links=[]
for(const [src,dst] of Object.entries(sided))for(const [long,short] of [['Left','L'],['Right','R']])links.push([src+long,dst+short,1])
for(const [src,dst] of [['jawOpen','jawOpen'],['jawLeft','jawLeft'],['jawRight','jawRight'],['jawForward','jawFwd']])links.push([src,dst,1])
for(const s of ['L','R']){
  links.push(['browInnerUp','browRaiseIn'+s,1],['cheekPuff','mouthCheekBlow'+s,1])
  for(const [src,dst] of [['mouthPucker','mouthLipsPurse'],['mouthFunnel','mouthFunnel']])for(const u of ['U','D'])links.push([src,dst+u+s,1])
}
export function scoreMap(categories=[]){const result={};for(const c of categories)if(typeof c.categoryName==='string')result[c.categoryName]=sat(c.score);return result}
export function facialMapping(names){
  const ids=new Map(names.map((n,i)=>[n,i])),active=links.filter(([,n])=>ids.has(n)).map(([source,n,g])=>[source,ids.get(n),g])
  return {count:active.length,apply(raw,base,scores,neutral={},gain=1,swap=false){
    raw.set(base);for(const [key,id,g] of active){
      const source=swap?key.replace(/Left$|Right$/,x=>x==='Left'?'Right':'Left'):key
      const floor=sat(neutral[source]??0),v=sat(scores[source]??0)
      const delta=sat((v-floor)/Math.max(.15,1-floor)*gain*g)
      raw[id]=sat(base[id]+(1-base[id])*delta)
    }return raw
  }}
}
export function smoothScores(previous,next,dt,smoothing){
  const result={};for(const key of new Set([...Object.keys(previous),...Object.keys(next)])){
    const speed=key.startsWith('eyeBlink')?32:Math.max(3,36-30*smoothing)
    const k=1-Math.exp(-Math.max(0,Math.min(dt,.3))*speed)
    result[key]=sat((previous[key]??0)+((next[key]??0)-(previous[key]??0))*k)
  }return result
}
