// The shared list of face controls on the GNM body. New controls are picked up by
// themselves. These need the installed GNM body and are skipped without it.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Color,Ray,Vector3} from 'three'
import {existsSync,readFileSync} from 'node:fs'
import {addonPath} from '../../services/addon-path.mjs'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {controls,expressions,expressionPresets,faceSettings} from '../../src/head/catalog.js'
import {anatomy} from '../../src/head/anatomy.js'
import {performanceControls} from '../../src/head/performance.js'
import {smileControls} from '../../src/head/dental-identity.js'
import {browSection,browStyle} from '../../src/portrait/brows.js'
import {surfaceRegion,regionControls} from '../../src/app/control-regions.js'
import {digitControls} from '../../src/extremities/controls.js'
import {createFaceRelax} from '../../src/app/face-relax.js'
import {smoothingStroke} from '../../src/head/smoothing.js'
import {createPortrait} from '../../src/portrait/index.js'
import {evaluatePortrait} from '../../src/app/auto-align/portrait-sampler.js'
import {measureHead,solveBalance} from '../../src/precision/balance/solver.js'
import {restoreTab} from '../../src/app/reset.js'
import {stateFor} from '../../src/app/runtime.js'
import {fitRF} from '../../src/precision/balance/rf.js'
import {faceDocument,faceJSON,parseFace} from '../../src/precision/document.js'
import {referenceCrop} from '../../src/app/reference-focus.js'
import {cameraForReference} from '../../src/app/reference-camera.js'
import {createView} from '../../src/app/auto-align/features.js'
import {waterlines} from '../../src/gnm/head/places.js'
import {encodePerson} from '../../src/gnm/likeness/person.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file)),head=body?.head
const mm=body&&Float64Array.from(head.chart,(v,k)=>1000*v-(k%3===1?1600:0))
const count=head?.vertexCount
function face(settings={}){
  const m=body.evaluate({},'relaxed',{head:{...faceSettings(),...settings}})
  return {skin:head.skin(m.restPositions).slice(),teeth:m.head.surface.teeth.slice(),eyes:m.head.eyes.map(q=>q.toArray()),globes:m.restJoints.slice()}
}
const neutral=body&&face()
// Eyes that ask more of the lids than an average face does.
const hooded=encodePerson({eyes:{width:-.3,height:-.8,tilt:-.9,hood:.9,fold:.7,show:-.3}}),wide=encodePerson({eyes:{width:1.2,height:.5,lower:.2,tilt:.6,show:.25,fold:.2}})
// How far the skin of each half moves in millimetres, where, and what else moves.
function change(from,to){
  const moved=Float64Array.from({length:count},(_,i)=>1000*Math.hypot(...[0,1,2].map(c=>to.skin[3*i+c]-from.skin[3*i+c])))
  const centre=[0,0,0],halves=[0,0]
  let weight=0,peak=0
  moved.forEach((d,i)=>{
    const x=mm[3*i]
    peak=Math.max(peak,d);weight+=d*d
    ;[Math.abs(x),mm[3*i+1],mm[3*i+2]].forEach((v,c)=>{centre[c]+=d*d*v})
    // The midline belongs to neither side.
    if(Math.abs(x)>14)halves[x>0?0:1]=Math.max(halves[x>0?0:1],d)
  })
  const at=centre.map(v=>v/Math.max(1e-9,weight))
  let far=0
  moved.forEach((d,i)=>{if(Math.hypot(Math.abs(mm[3*i])-at[0],mm[3*i+1]-at[1],mm[3*i+2]-at[2])>95)far=Math.max(far,d)})
  const largest=(a,b)=>a.reduce((max,v,i)=>Math.max(max,Math.abs(v-b[i])),0)
  return {peak,at,left:halves[0],right:halves[1],far,teeth:1000*largest(from.teeth,to.teeth),gaze:largest(from.eyes.flat(),to.eyes.flat()),globes:1000*largest(from.globes,to.globes)}
}
// Middle of every group on the left half of the reference face, and how far from
// it the middle of a change may lie, in millimetres.
const places={
  Proportions:[[50,30,20],95],Brows:[[34,30,104],30],Eyes:[[33,8,102],24],Nose:[[9,-22,124],28],Cheeks:[[42,-46,96],36],
  Mouth:[[16,-62,116],26],Lips:[[13,-64,119],30],'Jaw and chin':[[34,-88,78],48],Ears:[[78,-15,8],34],Outline:[[42,-25,85],85],
  Chin:[[10,-97,103],28],'Upper jaw':[[18,-46,113],34],'Lower jaw':[[36,-95,70],55],Skeleton:[[27,-70,95],55],Tissue:[[40,-40,95],85],
  'Brow muscles':[[34,25,104],70],Jaw:[[20,-78,102],30],'Facial performance':[[30,-20,105],80],Neck:[[38,-110,40],55]
}
// Controls listed in one group that act on a neighbouring part of the face.
const neighbours={cheekRaise:'Cheeks',chinFold:'Chin',neckTaper:'Neck',underJaw:'Neck'}
function inPlace(name,id,listed,at){
  const group=neighbours[id]??listed,place=places[group]
  assert.ok(place,name+': the group '+group+' has no place on the face yet')
  const [centre,reach]=place,gap=Math.hypot(...at.map((v,c)=>v-centre[c]))
  return gap<=reach?[]:[name+' acts at '+at.map(Math.round)+', '+Math.round(gap)+' mm from its part of the face']
}
// Settings some controls build on: they shape another edit, or a moving jaw.
const context={
  lowerUndercut:{anatomy:{lowerShelf:100}},cheekSeptum:{anatomy:{cheekTransfer:100}},pivotHeight:{expression:{jawOpen:1}},
  pivotDepth:{expression:{jawOpen:1}},openingGlide:{expression:{jawOpen:1}},sideGlide:{expression:{jawShift:1}},
  lipContact:{expression:{jawOpen:.3}},seal:{expression:{jawOpen:.3}}
}
const both=values=>({left:values,right:values})
const base=id=>{const {anatomy,expression}=context[id]??{};return {anatomy:both(anatomy??{}),expression:expression??{}}}

test('every shape control of the shared list moves its own part of the GNM face, both sides alike, and gives it back at zero',{skip},()=>{
  const wrong=[]
  for(const {id,group,min,max} of controls)for(const value of [min,max]){
    const name=id+' '+value,{peak,at,left,right,far}=change(neutral,face({values:{[id]:value}}))
    if(peak<.8)wrong.push(name+' moves only '+peak.toFixed(2)+' mm')
    else wrong.push(...inPlace(name,id,group,at))
    if(group!=='Proportions'&&far>.12*peak)wrong.push(name+' also moves skin far away by '+far.toFixed(2)+' mm')
    if(Math.abs(left-right)>.12*peak)wrong.push(name+' moves the sides by '+left.toFixed(2)+' and '+right.toFixed(2)+' mm')
  }
  assert.deepEqual(wrong,[])
  assert.deepEqual(face({values:Object.fromEntries(controls.map(({id})=>[id,0]))}).skin,neutral.skin)
})

test('every precision control of the shared list moves its own part of the GNM face, on its own side, and gives it back at zero',{skip},()=>{
  const wrong=[]
  for(const [region,rows] of Object.entries(anatomy))for(const {id,frame,paired} of rows){
    const name=region+' '+id,given=base(id),set=value=>({...given,anatomy:{left:{...given.anatomy.left,[id]:value},right:{...given.anatomy.right,...(paired?{[id]:value}:{})}}})
    // Brow hair is drawn on the skin and does not move it.
    if(/^hair[A-Z]/.test(id)){
      if(browStyle({},.5,set(100).anatomy).key===browStyle({},.5,given.anatomy).key)wrong.push(name+' leaves the brow hair as it is')
      continue
    }
    const from=face(given),{peak,at,left,right,far,teeth}=change(from,face(set(100)))
    if(Math.max(peak,teeth)<.05)wrong.push(name+' moves nothing')
    else if(peak>=.05)wrong.push(...inPlace(name,id,region,at))
    if(!paired&&!frame&&right>.32*peak)wrong.push(name+' on the left moves the right by '+right.toFixed(2)+' of '+peak.toFixed(2)+' mm')
    if(!paired&&right>left)wrong.push(name+' moves the wrong side')
    if(far>.35*peak+.05)wrong.push(name+' also moves skin far away by '+far.toFixed(2)+' mm')
    if(change(from,face(set(0))).peak)wrong.push(name+' does not come back at zero')
  }
  assert.deepEqual(wrong,[])
})

test('every expression of the shared list moves its own part of the GNM face on the side it names',{skip},()=>{
  const wrong=[]
  for(const {id,group,min,max} of [...expressions,...performanceControls])for(const value of [min,max]){
    if(!value)continue
    const given=base(id).expression,from=face({faceFidelity:true,expression:given})
    const name=id+' '+value,{peak,at,left,right,gaze,far}=change(from,face({faceFidelity:true,expression:{...given,[id]:value}}))
    if(/^look/.test(id)){if(gaze<.1)wrong.push(name+' does not turn the eyes')}
    else if(peak<.8)wrong.push(name+' moves only '+peak.toFixed(2)+' mm')
    wrong.push(...inPlace(name,id,group,at))
    if(far>.2*peak)wrong.push(name+' also moves skin far away by '+far.toFixed(2)+' mm')
    const side=/[a-z]([LR])$/.exec(id)?.[1],[own,other]=side==='R'?[right,left]:[left,right]
    if(side?other>.45*own:Math.abs(left-right)>.15*peak)wrong.push(name+' moves the left by '+left.toFixed(2)+' and the right by '+right.toFixed(2)+' mm')
  }
  const smile={smile:1},plain=face({expression:smile})
  for(const {id} of smileControls)if(change(plain,face({expression:smile,smileStyle:{[id]:1}})).peak<.5)wrong.push('Smile style '+id+' moves nothing')
  assert.deepEqual(wrong,[])
})

test('closed GNM lids meet in front of the eyeball and closed lips do not pass through each other',{skip},()=>{
  const shapes=[{},{preset:hooded},{preset:wide},{values:{eyeSize:100,eyeOpen:100}},{values:{eyeDepth:-100}}]
  const point=(points,i)=>[0,1,2].map(c=>1000*points[3*i+c]),gap=(a,b)=>Math.hypot(...a.map((v,c)=>v-b[c]))
  const place=head.lids.map(([upper])=>upper.slice(3,-3))
  for(const shape of shapes){
    const plain=face({...shape,expression:{blink:1}}).skin
    // The point of the lower rim that each point of the upper one meets in a blink.
    const partner=place.map((row,h)=>row.map(i=>head.lids[h][1].reduce((a,b)=>gap(point(plain,i),point(plain,a))<=gap(point(plain,i),point(plain,b))?a:b)))
    const meeting=skin=>place.map((row,h)=>row.map((i,k)=>{
      const upper=point(skin,i),lower=point(skin,partner[h][k])
      return {height:upper[1]-lower[1],apart:gap(upper,lower)}
    }))
    const blink=meeting(plain)
    for(const extra of [{},{lookX:1,lookY:-1},{smile:1,squint:1}]){
      const name=JSON.stringify([shape,extra]),{skin,globes}=face({...shape,expression:{blink:1,...extra}})
      meeting(skin).forEach((row,h)=>row.forEach(({height,apart},k)=>{
        const joint=body.jointNames.indexOf(h?'eye_l':'eye_r'),centre=[0,1,2].map(c=>1000*globes[3*joint+c])
        assert.ok(height<.7&&apart<3,name+' leaves the lids '+apart.toFixed(2)+' mm apart')
        assert.ok(height>blink[h][k].height-.6,name+' pushes the lids '+(blink[h][k].height-height).toFixed(2)+' mm further through each other than a blink')
        assert.ok(gap(point(skin,place[h][k]),centre)>14.4,name+' closes the lid inside the eyeball')
      }))
    }
  }
  const [above,below]=head.lipSeam,open=points=>above.map((i,k)=>1000*(points[3*i+1]-points[3*below[k]+1]))
  const rest=open(neutral.skin)
  for(const [name,preset] of Object.entries(expressionPresets)){
    const now=open(face({expression:preset.values}).skin)
    now.forEach((d,k)=>assert.ok(d>Math.min(0,rest[k])-.6,name+' pushes the lips '+(-d).toFixed(2)+' mm into each other'))
  }
})

// The published opening is a fifth narrower than an adult's, which read as button holes.
test('the eyes of GNM and of every starter face are open as wide as those of an adult',{skip},()=>{
  for(const preset of ['neutral',...Object.keys(head.nativePresets)]){
    const {skin}=face({preset}),at=i=>[0,1,2].map(c=>1000*skin[3*i+c]),[upper,lower]=head.lids[1].map(row=>row.map(at))
    // The skin closes round the corners a little outside the last lashes.
    const wide=Math.max(...upper.map(p=>p[0]))-Math.min(...upper.map(p=>p[0]))
    const high=Math.max(...upper.map(p=>p[1]-lower.reduce((a,b)=>Math.abs(a[0]-p[0])<Math.abs(b[0]-p[0])?a:b)[1]))
    assert.ok(wide>23&&wide<31&&high>6.5&&high<14.5,preset+' has an opening of '+wide.toFixed(1)+' by '+high.toFixed(1)+' mm')
  }
})

// A lid that passes in front of the pupil let the cornea through.
test('no GNM lid sinks into the cornea on its way down',{skip},()=>{
  const {data,eyes,mesh}=body,g=data.groupNames.indexOf('eye_sockets'),lining=new Set(waterlines.flat().flatMap(i=>[i,data.mirror[i]]))
  for(let k=data.groupOffsets[g];k<data.groupOffsets[g+1];k++)if(data.groupWeights[k]>60)lining.add(data.groupIds[k])
  const lids=Array.from({length:count},(_,i)=>i).filter(i=>{
    const [x,y]=[Math.abs(mm[3*i]),mm[3*i+1]]
    return x>=22&&x<=42&&y>=2&&y<=30&&!lining.has(mesh.kept[head.offset+i])
  })
  const portrait=createPortrait(body),ray=new Ray(),hit=new Vector3()
  for(const preset of ['neutral',hooded,wide,...Object.keys(head.nativePresets)])for(const expression of [{},{blink:.3},{blink:.5},{blink:.7},{blink:1}]){
    const m=body.evaluate({},'relaxed',{head:{...faceSettings(),preset,expression}})
    portrait.update(m,{faceFidelity:true,mode:'studio',hair:'none',frame:0,skin:new Color('#e4b7a6'),hairColor:new Color('#302328')})
    portrait.group.updateMatrixWorld(true)
    for(const {side,joint} of eyes.sides){
      const {geometry:{index,attributes:{position}},matrixWorld}=portrait.group.getObjectByName(side>0?'Left eye':'Right eye')
      const centre=ray.origin.fromArray(m.joints,3*joint),points=Array.from({length:position.count},(_,i)=>new Vector3().fromBufferAttribute(position,i).applyMatrix4(matrixWorld).sub(centre))
      // The cornea is the part of the eyeball that stands out farthest.
      const apex=points.reduce((far,v)=>v.lengthSq()>far.lengthSq()?v:far).clone().normalize(),front=points.map(v=>v.dot(apex)/v.length()>.82)
      const cornea=Array.from({length:index.count/3},(_,k)=>[0,1,2].map(c=>index.getX(3*k+c))).filter(row=>row.every(i=>front[i])).map(row=>row.map(i=>points[i].clone().add(centre)))
      assert.ok(cornea.length>100)
      for(const i of lids)if(side*mm[3*i]>0){
        const v=new Vector3().fromArray(m.positions,3*(head.offset+i)).sub(centre),reach=v.length()
        ray.direction.copy(v).divideScalar(reach)
        for(const [a,b,c] of cornea)if(ray.intersectTriangle(a,b,c,false,hit)){
          const depth=1000*(hit.distanceTo(centre)-reach)
          assert.ok(depth<0,JSON.stringify([preset,expression])+' has a lid '+depth.toFixed(2)+' mm inside the cornea')
        }
      }
    }
  }
  portrait.dispose()
})

test('a GNM smile lifts the corners of the mouth above its middle and folds the cheek beside the nose',{skip},()=>{
  const {sites}=head,at=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]].map(v=>1000*v),rest=face({}).skin.slice(),smile=face({expression:{smile:1}}).skin
  const rise=i=>at(smile,i)[1]-at(rest,i)[1]
  assert.ok(rise(sites.mouthCorner)-rise(sites.lowerLip)>4,'the corners rise '+(rise(sites.mouthCorner)-rise(sites.lowerLip)).toFixed(1)+' mm above the middle')
  // How far the skin comes forward beside the fold, on the lip and on the cheek, and in it.
  const {template}=body.data,forward=(x,y)=>{
    let best=Infinity,found=0
    for(let i=0;i<count;i++){
      const k=3*body.mesh.kept[head.offset+i],d=Math.hypot(1000*template[k]-x,1000*template[k+1]-1600-y)
      if(d<best&&template[k+2]>.09){best=d;found=i}
    }
    return at(smile,found)[2]-at(rest,found)[2]
  }
  const depth=(forward(18,-50)+forward(34,-41))/2-forward(25,-46)
  assert.ok(depth>1.6,'the skin sinks '+depth.toFixed(2)+' mm in the fold beside the nose')
})

test('the upper GNM lid follows the eye, so that a look up keeps the iris and a look down shows no white above it',{skip},()=>{
  const [[row]]=head.lids,height=rawExpression=>{const {skin}=face({rawExpression});return Math.max(...row.map(i=>1000*skin[3*i+1]))}
  const rise=height({eyeLookUpL:1,eyeLookUpR:1})-height({}),drop=height({})-height({eyeLookDownL:1,eyeLookDownR:1})
  assert.ok(rise>3,'the lid rises '+rise.toFixed(2)+' mm while the iris rises about 6')
  assert.ok(drop>6.2,'the lid drops '+drop.toFixed(2)+' mm while the iris drops about 8')
})

test('GNM lips stay in front of the teeth when a narrow mouth smiles or stretches',{skip},()=>{
  const shapes=[{mouthWidth:-100,lowerLip:-100,jawWidth:-100,chinLength:100},{mouthWidth:-100,mouthDepth:-100}]
  const [above,below]=head.lipSeam
  for(const values of shapes)for(const expression of [{},{smile:1,jawOpen:.3},{stretch:1},{upperLip:1,lowerLip:1}]){
    const {skin,teeth}=face({values,expression}),centre=[0,0,0]
    for(let i=0;i<teeth.length;i++)centre[i%3]+=3*teeth[i]/teeth.length
    for(const i of [...above,...below]){
      let nearest=Infinity,k=0
      for(let j=0;j<teeth.length;j+=3){
        const d=Math.hypot(skin[3*i]-teeth[j],skin[3*i+1]-teeth[j+1],skin[3*i+2]-teeth[j+2])
        if(d<nearest){nearest=d;k=j}
      }
      const outward=[0,2].reduce((sum,c)=>sum+(skin[3*i+c]-teeth[k+c])*(teeth[k+c]-centre[c]),0)/Math.hypot(teeth[k]-centre[0],teeth[k+2]-centre[2])
      // The teeth that are drawn stand about a millimetre in front of the published ones.
      assert.ok(outward>.0012,JSON.stringify({values,expression})+' leaves the lips '+(1000*outward).toFixed(2)+' mm in front of the published teeth')
    }
  }
})

test('Find controls offers controls that exist wherever the GNM body is pointed at',{skip},()=>{
  const ctx={body,s:{engine:'gnm'}},known=new Set([...body.controls,...controls,...digitControls].map(({id})=>id)),found=new Map()
  for(let i=0;i<body.anchor.length/3;i++)if(!found.has(surfaceRegion(body,i)))found.set(surfaceRegion(body,i),i)
  for(const [region] of found){
    const {title,items}=regionControls(ctx,region,{digits:digitControls})
    assert.ok(title&&items.length,region+' has no controls')
    for(const {id} of items)assert.ok(known.has(id)||id==='scale',region+' offers '+id+', which this body does not have')
  }
  for(const region of ['nose','mouth','eye','brow','ear','chin','thigh','hand'])assert.ok(found.has(region),'nothing leads to '+region)
})

// The reset looks the controls of the eyes up on the head of the project.
test('Reset Eyes gives a GNM project its eyes back and leaves the mouth',{skip},()=>{
  const base=stateFor(undefined,'gnm'),s=structuredClone(base)
  s.look.eyeColor='#123456';s.head.values={eyeSize:40,mouthWidth:30};s.head.expression={blink:.5,smile:.4}
  restoreTab(s,base,'Eyes','Iris',head)
  assert.equal(s.look.eyeColor,base.look.eyeColor)
  assert.deepEqual([s.head.values,s.head.expression],[{mouthWidth:30},{smile:.4}])
})

test('a face brush on GNM works on the skin under the pointer and nowhere else',{skip},()=>{
  const at=i=>[0,1,2].map(c=>mm[3*i+c]),radius=12
  const s={engine:'gnm',head:faceSettings()},model=body.evaluate({},'relaxed',{head:s.head})
  for(const name of ['chinPoint','cheekMiddle','midCheek']){
    const id=head.sites[name],away=key=>Math.hypot(...at(+key).map((v,c)=>v-at(id)[c]))
    const near=Array.from({length:count},(_,i)=>i).filter(i=>head.canDetail(i)&&away(i)<radius*.7)
    const painted=smoothingStroke({anchor:head.mesh.anchor,head},{},{radius,strength:60,mode:'Paint'})(id)
    assert.ok(near.every(i=>painted[i]),'Paint leaves skin out at '+name)
    const smoothed=createFaceRelax({s,body,model},{radius,strength:100}).dab(id,8).offsets
    assert.ok(near.filter(i=>smoothed[i]).length>.8*near.length,'Smooth leaves skin out at '+name)
    for(const offsets of [painted,smoothed])assert.ok(Object.keys(offsets).every(key=>away(key)<=radius),'A brush at '+name+' reaches past its edge')
  }
})

test('Face balance on GNM reaches a reachable target and moves the brows towards the mask',{skip},()=>{
  const settings=faceSettings(),ask={rig:head,data:body,head:settings}
  const target=measureHead(head,body,{...settings,values:{eyeSpace:50}}).ratios
  const found=solveBalance({...ask,target,enabled:new Set(['eyeSpace']),strength:100})
  assert.ok(Math.abs(found.values.eyeSpace-50)<=3,found.message)
  const brows=fitRF({...ask,enabled:new Set(['brows','thickness'])})
  assert.ok(brows.at(100).browRms<.95*brows.browInitial)
  // A fold check that looks at the wrong triangles stops this fit early.
  const whole=fitRF({...ask,enabled:new Set(['eyeSpace','eyes','noseWidth','noseLength','mouthWidth','mouthHeight','lips','jawWidth','chin','cheeks'])})
  assert.ok(whole.at(100).rms<.5*whole.initial,whole.initial+' to '+whole.at(100).rms)
})

test('a GNM face file is read by the GNM head and refused when a point lies off its skin',{skip},()=>{
  const edit=id=>JSON.parse(faceJSON(faceDocument({...faceSettings(),values:{noseWidth:40},precision:{version:1,strength:1,points:{[id]:[1,0,2,12]}}},{},'Face','gnm')))
  assert.equal(parseFace(edit(head.sites.noseTip),head,'gnm').head.values.noseWidth,40)
  assert.throws(()=>parseFace(edit(count+5),head,'gnm'),/Invalid point/)
})

test('measuring another GNM face leaves the face on screen where it is when its eyes move',{skip},()=>{
  const settings=faceSettings(),model=body.evaluate({height:190},'relaxed',{head:settings})
  measureHead(head,body,{...settings,values:{noseWidth:60}})
  const live=head.livePose(model)(model.head.raw)
  const gap=head.skin(live.positions).reduce((max,v,k)=>Math.max(max,Math.abs(v-model.restPositions[3*head.offset+k])),0)
  assert.ok(1000*gap<.001,'The face jumps '+1000*gap+' mm')
})

test('two portraits of a posed GNM body are the same portrait',{skip},()=>{
  const evaluate=({pose,angles})=>body.evaluate({},pose,{head:faceSettings(),angles})
  const ctx={fitIdentity:(_,s)=>evaluate(s),model:evaluate({pose:'squat',angles:{head:[20,10,5]}})}
  const [first,second]=[1,2].map(()=>evaluatePortrait(ctx,{pose:'a',angles:{}}).positions)
  assert.ok(first.every((v,k)=>Math.abs(v-second[k])<1e-6))
})

test('the reference board finds the eyes, the mouth and the tilt of a photo on a GNM face',{skip},()=>{
  const model=body.evaluate({},'relaxed',{head:faceSettings()}),joint=3*body.jointNames.indexOf('head')
  const stage={model,figure:{group:{position:new Vector3()}}},ctx={body,stage,model}
  const view={angle:'Front',item:()=>null,viewCamera:cameraForReference()}
  const crop=id=>referenceCrop(ctx,view,{id,side:'both'},null,0,800,600,1)
  const [whole,eyes,mouth]=['head','eyes','mouth'].map(crop),height=c=>1000*(c.y-model.joints[joint+1])
  assert.ok(Math.abs(height(whole)-52)<2)
  assert.ok(height(eyes)-height(mouth)>50&&height(eyes)-height(mouth)<95)

  // Where a detector would mark this very face: five clear points and the lids.
  const points=Array.from({length:478},()=>({confidence:0}))
  const marks={outerCanthus:[263,33],innerCanthus:[362,133],mouthCorner:[291,61],noseTip:[1],chinPoint:[175],upperLid:[386,159],lowerLid:[374,145]}
  const [pivotX,pivotY]=[model.joints[joint],model.joints[joint+1]+.052],size=.4
  for(const [name,[left,right]] of Object.entries(marks)){
    const id=head.sites[name],put=(index,v)=>{points[index]={confidence:1,x:(model.positions[3*v]-pivotX)/size,y:(model.positions[3*v+1]-pivotY)/size}}
    put(left,head.offset+id)
    if(right!==undefined)put(right,head.offset+head.mirrorVertex(id))
  }
  const placed=createView(ctx,{angle:'Front',key:'faceReferenceFront',item:()=>({height:size,x:0,y:0})},{points,ratio:1},true,'photo').measure(model,'photo').placement
  assert.ok(Math.abs(placed.rotation)<.2&&Math.abs(placed.height-size)<.004,JSON.stringify(placed))
})

// The published raise moves the lower edge of a brow half as far as the upper one, which
// drew brows two thirds taller whenever a face looked surprised.
test('a raised GNM brow keeps the height of its hair',{skip},()=>{
  const raised=face({rawExpression:Object.fromEntries(['browRaiseInL','browRaiseInR','browRaiseOuterL','browRaiseOuterR'].map(id=>[id,1]))})
  const style=browStyle({},.5),lift=(x,y)=>{
    let sum=0,total=0
    for(let i=0;i<count;i++){
      const d=(mm[3*i]-x)**2+(mm[3*i+1]-y)**2
      if(mm[3*i+2]<75||d>36)continue
      const w=Math.exp(-d/4)
      total+=w;sum+=w*1000*(raised.skin[3*i+1]-neutral.skin[3*i+1])
    }
    return sum/total
  }
  for(const side of [1,-1])for(const t of [.2,.35,.5,.65]){
    const {x,y,radius}=browSection(t,side,style),[low,high]=[-1,1].map(edge=>lift(side*x,y+edge*radius))
    assert.ok(low>6&&(high-low)/(2*radius)<1/3,`at ${Math.round(side*x)} mm the edges rise ${low.toFixed(1)} and ${high.toFixed(1)} mm`)
  }
})
