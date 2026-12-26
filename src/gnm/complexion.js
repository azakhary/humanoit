// Colour regions of GNM skin: openings, blood close to the surface, lighter palms and
// soles, darker or redder joints, and the mouth lining. The face itself takes the
// pigment, cosmetics and shade that the portrait draws on every head.
import {Color,Quaternion,Vector3} from 'three'
import {fingers,toes as toeNames} from '../extremities/controls.js'
import {sat,smooth,spot} from '../portrait/surface.js'

const digit=/^(\w+)_(?:metacarpal|0\d)_[lr]$/
const wetParts={mouth_sock:[.30,.055,.05],tongue:[.42,.13,.115],gums:[.48,.17,.155],teeth:[.74,.69,.57]}

export function complexion({rig,rest,normal,form,shade,nailTone,chart,head}){
  const {count,settleLids}=rig.mesh
  const features=new Float32Array(4*count),lining=new Map()
  for(const name of Object.keys(wetParts))for(const i of chart.group(name))lining.set(i,wetParts[name])
  const lips=new Set([...chart.group('upper_lip'),...chart.group('lower_lip')])
  const eyes=new Set(chart.group('eyes'))
  // blood, pale (palm and sole), joint
  const regions=new Float32Array(3*count),face=new Float32Array(3*count).fill(1)
  const limb=limbRegions(rig,rest,normal)
  for(let i=0;i<count;i++){
    const x=Math.abs(form[3*i])*1000,y=form[3*i+1]*1000-1600,z=form[3*i+2]*1000
    features[4*i+3]=nailTone[i]
    regions.set(limb(i),3*i)
    if(y<-116||y>125||eyes.has(i))continue
    const open=shade[3*i+1]/255
    if(lips.has(i))features[4*i]=1
    if(lining.has(i))features[4*i+1]=lining.get(i)===wetParts.teeth?0:.85
    // No studio light reaches the inside of the nostrils and lips.
    const nostril=lips.has(i)||y<-46||y>0||z<100?0:smooth(.74,.5,open)*smooth(17,14.5,x)
    const inside=Math.max(nostril,lips.has(i)?Math.max(1-chart.lipBand[3*i+2],.9*smooth(.3,.04,Math.abs(chart.lipBand[3*i+1]))):0)
    if(!lining.has(i))features[4*i+1]=inside
    const tear=spot(x,y,20.2,5.6,2,1.6)*smooth(90,98,z)
    let blood=.56*tear
    if(z>45)blood+=.72*spot(x,y,47,-22,23,16)+.61*spot(x,y,5,-29,16,14)
    const ear=x>64&&z<51?smooth(64,73,x)*spot(z,y,8,-17,25,34):0
    blood+=ear
    features[4*i+2]=sat(blood)
    const dye=(t,r,g,b)=>{
      face[3*i]*=1+t*(r-1);face[3*i+1]*=1+t*(g-1);face[3*i+2]*=1+t*(b-1)
    }
    // Light hardly reaches the bowl of the ear.
    if(ear)dye(.8*ear*smooth(.8,.45,open),.7,.56,.52)
    if(!lining.has(i)&&z>=42)dye(inside,.5,.3,.28)
  }
  const color=new Color(),worn=new Float32Array(3*count),result=new Float32Array(3*count)
  let tone,tint
  // A palm keeps little melanin, so it lightens most on dark skin. Blood
  // shows at the joints of light skin; dark skin gathers pigment there.
  function toneTint(skin){
    if(tone===skin&&tint)return tint
    tone=skin
    color.set(skin)
    // The tint multiplies the skin tone, so no channel may be zero.
    const [r,g,b]=color.toArray().map(v=>Math.max(.002,v)),light=.2126*r+.7152*g+.0722*b
    const palm=Math.max(light,.58*Math.sqrt(light))/light,fair=smooth(.06,.36,light)
    tint=new Float32Array(3*count)
    for(let i=0;i<count;i++){
      const k=3*i,own=lining.get(i)
      if(own){
        tint.set([own[0]/r,own[1]/g,own[2]/b],k)
        continue
      }
      const [red,pale,joint]=regions.subarray(k,k+3)
      const lift=1+pale*(palm-1),flush=red*(.45+.55*fair)
      const joints=joint*(fair-.45)
      tint[k]=face[k]*lift*(1+.03*flush)*(1+pale*.02)*(1+(joints>0?.05:.30)*joints)
      tint[k+1]=face[k+1]*lift*(1-.17*flush)*(1-pale*.035)*(1-(joints>0?.20:-.42)*joints)
      tint[k+2]=face[k+2]*lift*(1-.14*flush)*(1-pale*.03)*(1-(joints>0?.17:-.46)*joints)
    }
    return tint
  }
  // face is what the portrait puts on the head, as a multiplier per vertex of its skin.
  function skinTint(face,skin=tone){
    worn.fill(1)
    worn.set(face,3*head.offset)
    for(const [id,...colour] of head.lidTint)for(let c=0;c<3;c++)worn[3*(head.offset+id)+c]*=colour[c]
    settleLids(worn)
    const own=toneTint(skin)
    for(let i=0;i<result.length;i++)result[i]=own[i]*worn[i]
    return result
  }
  // The colours of a surface, whenever they change. Those of the feet lie over those of the skin.
  function painter(footTint){
    let face,shown,feet,whole
    return ({skin,footDetail},next)=>{
      if(next)face=next
      const study=footTint(footDetail),fresh=face&&(next||shown!==skin)
      if(!fresh&&study===feet)return
      if(fresh)whole=skinTint(face,skin).slice()
      shown=skin;feet=study
      if(!study)return whole??new Float32Array(3*count).fill(1)
      return whole?whole.map((v,i)=>v*study[i]):study
    }
  }
  return {features,skinTint,painter}
}

function limbRegions({skeleton:{limbs,index},offsets,jointIds},{positions:anchor,joints,rotations},normal){
  const at=name=>new Vector3().fromArray(joints,3*index.get(name))
  const sides=Object.fromEntries([['l',1],['r',-1]].map(([tag,sign])=>{
    const q=new Quaternion().fromArray(rotations,4*index.get('hand_'+tag))
    const palm=new Vector3(0,sign,0).applyQuaternion(q)
    const knuckles=[]
    for(const finger of fingers)for(const k of [1,2,3])
      if(finger!=='thumb'||k>1)knuckles.push([at(finger+'_0'+k+'_'+tag),k===1?.0085:k===2?.0072:.0055,k===1?.7:k===2?1:.75])
    const toes=toeNames.map(toe=>[at(toe+'_02_'+tag),.0095,.7])
    const wrist=at('hand_'+tag),along=at('middle_01_'+tag).sub(wrist).normalize()
    const tips=Object.fromEntries([...fingers.map(f=>[f,'2','3']),...toeNames.map(f=>[f,'1','2'])].map(([f,a,b])=>{
      const end=at(f+'_0'+b+'_'+tag)
      return [f,{end,axis:end.clone().sub(at(f+'_0'+a+'_'+tag)).normalize()}]
    }))
    return [tag,{tips,palm,wrist,along,knuckles,toes,knee:at('calf_'+tag),elbow:at('lowerarm_'+tag),
      ankle:at('foot_'+tag),ball:at('ball_'+tag)}]
  }))
  const p=new Vector3(),n=new Vector3()
  return i=>{
    const name=limbs[jointIds[offsets[i]]],tag=/_([lr])$/.exec(name)?.[1]
    if(!tag)return [0,0,0]
    const side=sides[tag]
    p.fromArray(anchor,3*i);n.fromArray(normal,3*i)
    const end=side.tips[digit.exec(name)?.[1]]
    const tip=end?smooth(-.007,.012,p.dot(end.axis)-end.end.dot(end.axis)):0
    const near=([centre,reach,gain])=>gain*Math.exp(-p.distanceToSquared(centre)/(reach*reach*3.2))
    if(/^(hand|thumb|index|middle|ring|pinky)_/.test(name)){
      const facing=n.dot(side.palm),inHand=smooth(-.004,.034,p.dot(side.along)-side.wrist.dot(side.along))
      const pale=inHand*smooth(-.15,.55,facing)
      const joint=smooth(.25,-.35,facing)*Math.max(...side.knuckles.map(near))
      return [.2*pale+tip*(.5-.2*pale),pale,.8*joint]
    }
    if(/^(foot|ball|\w+toe)_/.test(name)){
      const down=smooth(-.05,.62,-n.y)*smooth(.045,.022,p.y)
      const heel=smooth(.045,-.02,p.z-side.ankle.z+.03)*smooth(.055,.02,p.y)
      const pad=down*smooth(.05,0,Math.abs(p.z-side.ball.z))
      return [Math.max(.75*heel,.65*tip,.55*pad),down,.8*(1-down)*Math.max(...side.toes.map(near))]
    }
    if(/^(calf|thigh)_/.test(name)){
      const front=smooth(-.2,.6,n.z)*Math.exp(-(((p.y-side.knee.y-.012)/.042)**2))
      return [0,0,.16*front]
    }
    if(/^(lowerarm|upperarm)_/.test(name)){
      const back=smooth(0,.7,-n.z)*Math.exp(-p.distanceToSquared(side.elbow)/.0021)
      return [.15*back,0,.5*back]
    }
    return [0,0,0]
  }
}
