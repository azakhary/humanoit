// The face of a GNM body behind the same interface as the MetaHuman head of
// src/head/index.js. The face screens only ask this object what it can do.
import {createRegions,applyTransformEdit} from '../../head/regions.js'
import {createDmt} from '../../head/dmt.js'
import {makeStrokeTool} from '../../head/strokes.js'
import {createIdentity,shapeDelta} from '../../head/identity.js'
import {markerSet,measurements} from '../../head/landmarks.js'
import {createSupport} from '../../head/support.js'
import {jawFit} from '../../head/jaw.js'
import {ocularFit} from '../../head/ocular.js'
import {createAnatomy} from '../../head/anatomy.js'
import {precisionLayer} from '../../head/precision.js'
import {smoothingLayer,smoothingPins} from '../../head/smoothing.js'
import {neckBlend} from '../../head/neck.js'
import {clamp} from '../../math/mesh.js'
import {styleSmile} from '../../head/dental-identity.js'
import {performanceSettings} from '../../head/performance.js'
import {fittedHeadScale} from '../../head/scale.js'
import {expressionMap} from '../../head/rig.js'
import {browMechanics} from '../../head/brow-muscles.js'
import {nativeIdentity} from '../../head/library.js'
import {JOINTS} from '../../head/archive.js'
import {curves,groups} from '../../precision/features.js'
import {controls,expressions,expressionPresets,allExpressionPresets,allPresets,presets,teethControls} from '../../head/catalog.js'
import {createTables} from './tables.js'
import {layout,published,joints as toolJoints} from './layout.js'
import {slots,toArchive} from './archive.js'
import {pickHead} from './picker.js'
import {createExpression} from './expression.js'
import {createTeeth} from './teeth.js'
import {createLashes} from './lashes.js'
import {createEyeballs} from './eyeballs.js'
import {toReference} from './chart.js'
import {lidMargins} from './lids.js'
import {createSeat} from './seat.js'
import {contact,lashLines,vermilion,waterlines} from './places.js'
import {channels} from './channels.js'
import {mappedExpressions} from './mapped-expressions.js'
import {addFaces} from './library.js'
import {createLikeness} from '../likeness/model.js'
import {isPerson} from '../likeness/person.js'

const {head:H,left,right,count}=layout

// place carries a published point to the reference frame, bodyIds maps the
// published vertices to those of the body with its own feet and fingers.
export function createGnmHead({data,place,bodyIds,anchor,triangles,jointNames,joints,eyes}){
  const db=toArchive(createTables(data,place)),nativePresets=addFaces(db)
  const ids=Int32Array.from(published,id=>bodyIds.get(id)??-1),offset=ids[0]
  if(ids.includes(-1)||ids.subarray(0,H).some((id,i)=>id!==offset+i))throw Error('Unexpected GNM head layout.')
  const local=new Int32Array(anchor.length/3).fill(-1)
  ids.forEach((id,i)=>{local[id]=i})
  const mesh=limit=>Uint32Array.from(triangles).reduce((out,_,k,all)=>{
    if(k%3===0){
      const face=[local[all[k]],local[all[k+1]],local[all[k+2]]]
      if(face.every(i=>i>=0&&i<limit))out.push(...face)
    }
    return out
  },[])
  const skinFaces=Uint32Array.from(mesh(H)),partFaces=Uint32Array.from(mesh(count))
  const skin=array=>array.subarray(3*offset,3*(offset+H))
  const template=skin(anchor),anchorBlock=(lo,hi)=>Float32Array.from({length:3*(hi-lo)},(_,k)=>anchor[3*ids[lo+Math.floor(k/3)]+k%3])
  const toothFaces=partFaces.filter((_,k)=>{const j=k-k%3;return [0,1,2].every(c=>partFaces[j+c]>=H&&partFaces[j+c]<left)}).map(i=>i-H)
  const chart=Float32Array.from(db.charted.subarray(0,3*H),v=>.01*v),{archive}=db
  const listing=markerSet(db)
  db.regions=createRegions(db,db);db.dmt=createDmt(db)
  const identity=createIdentity(db,listing,finishDonor),stroke=makeStrokeTool(db,listing,identity)
  const wide=archive.skin(chart),wideTemplate=archive.skin(template)
  const support=createSupport(db,wide),sculpt=createAnatomy(db,wide),jaw=jawFit(db,wide),orbit=ocularFit(db,wide)
  const precision=precisionLayer(db,wideTemplate),blendNeck=neckBlend(wide)
  const expression=createExpression(db,data,skinFaces),teeth=createTeeth(anchorBlock(H,left),toothFaces)
  const express=expressionMap(db,browMechanics(db,(neutral,_,raw)=>expression.pose(neutral,raw).positions,p=>p,{triangles:skinFaces,anchor:chart}))
  const actionsOnly=expressionMap(db)
  const eyeJoints=eyes.sides.map(({joint})=>joint).reverse()
  const at=id=>local[bodyIds.get(id)],pair=id=>db.mirror[at(id)]
  const pressed=new Set([...contact.upper,...contact.lower].flatMap(id=>[at(id),pair(id)]))
  const guarded=skinFaces.filter((_,k)=>{const j=k-k%3;return [0,1,2].every(c=>!pressed.has(skinFaces[j+c]))})
  const bothEyes=rows=>[rows.map(row=>row.map(pair)),rows.map(row=>row.map(at))]
  const lashRows=bothEyes(lashLines)
  const eyesAt=joints=>[eyeJoints[1],eyeJoints[0]].map(j=>[0,1,2].map(c=>joints[3*j+c]))
  const centres=eyesAt(joints),drawnCentres=centres.map(at=>Array.from(toReference(at)))
  const eyeballs=createEyeballs(eyes.sides.map(({ids})=>ids))
  const lashes=createLashes(template,lashRows,{points:chart,centres:drawnCentres}),margins=lidMargins(template,lashRows,bothEyes(waterlines),centres,new Map(data.flesh.map(([id,w])=>[at(id),w])))
  const drawing={...teeth.layout,...lashes.layout,eyeRight:eyeballs.faces,eyeLeft:eyeballs.faces,
    eyeRightBase:toReference(eyeballs.globe(anchor,0,centres[0])),eyeLeftBase:toReference(eyeballs.globe(anchor,1,centres[1])),
    blinkLeft:channels.indexOf('eyeBlinkL'),blinkRight:channels.indexOf('eyeBlinkR')}
  const headJoint=jointNames.indexOf('head'),seat=createSeat(anchor,joints,place,headJoint)
  let relax

  function fitShape(base,{anatomy,precision:points,neckInfluence}){
    const shaped=sculpt(support(jaw(base,anatomy),anatomy),anatomy)
    const eyes=orbit(expression.browRest(shaped,anatomy,JOINTS),anatomy)
    return {eyes,shape:blendNeck(precision(eyes.open,points),neckInfluence)}
  }
  function smoothShape(base,settings,preview){
    if(!settings.smoothing&&!settings.localSmoothing)return base
    relax??=smoothingLayer(db,wideTemplate,skinFaces,wide)
    return relax(base,settings.smoothing,smoothingPins(listing,settings),preview,settings.localSmoothing)
  }
  function finishDonor(base,settings){
    const {shape,eyes}=fitShape(base,settings)
    return {shape:smoothShape(shape,settings),eyes}
  }

  // Three steps, each kept while the settings behind it stay the same: the shape,
  // the edits on top of it, and the smoothing.
  let shapeKey,projected,fitKey,unfiltered,smoothKey,delta,fieldState
  const fields=new WeakMap()
  function fit(settings,preview){
    const {expression:_e,rawExpression:_r,faceFidelity,tissue,smileCompression,smileStyle,teeth:_t,lashes:_l,precision:points,smoothing,
      localSmoothing,anatomy,hfVariant,hfStrength,hfRegions,hfIterations,neckFit,scale:_s,...shape}=settings
    const key=JSON.stringify(shape)
    if(key!==shapeKey){projected=shapeDelta(db,identity(shape),shape);shapeKey=key}
    const next=JSON.stringify([key,points,anatomy])
    if(next!==fitKey){unfiltered=fitShape(projected,settings).shape;fitKey=next;smoothKey=undefined}
    const finish=JSON.stringify([smoothing,localSmoothing,!!preview])
    if(finish!==smoothKey){
      fieldState=preview??{}
      delta=smoothShape(unfiltered,settings,fieldState)
      smoothKey=finish
    }
    return delta
  }
  // The fitted, expressionless head on a resting body.
  let resting
  function neutralOn(positions,settings,preview){
    const change=fit(settings,preview)
    // The brow muscles are calibrated once per neutral face, so an expression keeps it.
    if(resting?.change===change&&resting.positions===positions)return resting.out
    const out=new Float32Array(3*count),moved=archive.own(change)
    resting={change,positions,out}
    for(let i=0;i<count;i++){
      const k=.01*(i<H?db.mask[i]:1),b=3*ids[i]
      for(let c=0;c<3;c++)out[3*i+c]=positions[b+c]+k*moved[3*i+c]
    }
    margins.ids.forEach((id,k)=>{for(let c=0;c<3;c++)out[3*id+c]+=margins.rows[3*k+c]})
    return out
  }
  function jawPath(anatomy){
    const read=id=>clamp(((anatomy?.left?.[id]||0)+(anatomy?.right?.[id]||0))/200,-1,1)
    return {hinge:[1,2].map(c=>.01*delta[3*slots.hinge+c]),opening:read('openingGlide'),side:read('sideGlide')}
  }
  function showTeeth(settings,neutral){
    const at=name=>neutral[3*db.sites[name]],width=Math.abs(at('mouthCorner')*2)
    const spread=clamp(.63+(.050-width)*12,.31,.8),open=clamp(settings.teeth?.jawOpen??0,0,1)
    return actionsOnly({expression:{smile:.55,stretch:.4*spread,upperLip:.72,lowerLip:.8,jawOpen:.05+.75*open}})
  }

  let poseKey,source,cached,shown
  function present(rest,settings,inspectTeeth,preview){
    const key=JSON.stringify([settings,!!inspectTeeth,!!preview])
    if(key===poseKey&&source===rest.positions)return
    const neutral=neutralOn(rest.positions,settings,preview)
    const values=typeof settings.expression==='string'?allExpressionPresets[settings.expression]?.values:settings.expression
    const raw=inspectTeeth?showTeeth(settings,neutral):express(settings,neutral,neutral)
    const pose=inspectTeeth?raw:styleSmile(db,raw,settings.smileStyle),seal=inspectTeeth?0:values?.seal
    const motion={seal,path:jawPath(settings.anatomy)}
    const {positions,eyes}=expression.pose(neutral,pose,motion)
    // Everything the head adds, told on the neutral template.
    const own=new Float32Array(positions.length)
    for(let i=0;i<count;i++)for(let c=0;c<3;c++){const b=3*ids[i]+c;own[3*i+c]=positions[3*i+c]+anchor[b]-rest.positions[b]}
    const part=(lo,hi)=>own.subarray(3*lo,3*hi)
    const {jawOpen:_j,...identity}=settings.teeth??{}
    cached={brows:settings.anatomy,scale:fittedHeadScale(settings.scale),anchor:part(0,H),teeth:part(H,left),eyeLeft:part(left,right),
      eyeRight:part(right,count),lashes:part(count,count),lashStyle:settings.lashes??'default',inspectTeeth,raw,eyes,
      layout:drawing,dentition:{...identity,closedFrame:teeth.closed(neutral.subarray(3*H,3*left))},
      ...(settings.faceFidelity===true?{faceFidelity:true}:{})}
    if(fieldState.levels)fields.set(cached.anchor,fieldState.levels)
    const eyeShift=[slots.eyeLeft,slots.eyeRight].map(from=>[0,1,2].map(c=>.01*delta[3*from+c]))
    shown={neutral,positions,motion,settings,eyeShift}
    poseKey=key;source=rest.positions
  }
  // The resting body with this face on it. surface holds the parts of the head for what
  // is drawn on them, in the reference frame, and worn what the face was made from. The
  // reference head stays where it is when the body below it grows.
  function seated(rest,shown,face,head){
    const positions=rest.positions.slice(),bones=(rest.joints??joints).slice()
    for(let i=0;i<count;i++)positions.set(face.subarray(3*i,3*i+3),3*ids[i])
    eyeJoints.forEach((_,h)=>{
      for(let c=0;c<3;c++)bones[3*eyeJoints[h]+c]+=shown.eyeShift[h][c]
    })
    seat(positions,bones,head.scale,shown.settings.neckFit)
    const teeth=new Float32Array(3*(left-H)),centres=eyesAt(bones),[leftGaze,rightGaze]=head.eyes
    for(let i=H;i<left;i++)teeth.set(positions.subarray(3*ids[i],3*ids[i]+3),3*(i-H))
    const lift=[0,1,2].map(c=>bones[3*headJoint+c]-joints[3*headJoint+c])
    const surface=Object.fromEntries(Object.entries({anchor:skin(positions),teeth,lashes:lashes.guide(skin(positions),head.lashStyle,centres,head.scale),
      eyeRight:eyeballs.globe(positions,0,centres[0],rightGaze),eyeLeft:eyeballs.globe(positions,1,centres[1],leftGaze)}).map(([part,points])=>[part,toReference(points.map((v,i)=>v-lift[i%3]))]))
    const k=head.scale
    return {...rest,positions,joints:bones,head:{...head,surface,worn:{rest,shown}},headProjection:[k,0,0,0,0,k,0,0,0,0,k,0,0,0,0,1]}
  }
  function apply(rest,settings={},inspectTeeth=false,preview){
    present(rest,settings,inspectTeeth,preview)
    return seated(rest,shown,shown.positions,cached)
  }
  // The resting head of a model with other channels, for a face that moves while nothing is edited.
  function livePose({head}){
    const {rest,shown}=head.worn,{neutral,settings,motion}=shown,face=new Float32Array(neutral.length)
    return (raw,seal=motion.seal)=>{
      const {eyes}=expression.pose(neutral,styleSmile(db,raw,settings.smileStyle),{...motion,seal},face)
      return seated(rest,shown,face,{...head,raw,eyes})
    }
  }

  // The bare shape in the units of the reference face. Settings no face can wear throw.
  function neutral(settings={}){
    const change=fit(settings)
    return {head:Float32Array.from({length:3*H},(_,k)=>db.charted[k]+change[3*JOINTS+k])}
  }

  let info,infoKey,picker
  function transformInfo(h,id){
    const key=id+JSON.stringify(h)
    if(key!==infoKey){info=db.regions.bounds(identity(h),id);infoKey=key}
    return info
  }
  async function enablePicking(){
    return picker??=await pickHead({points:Float32Array.from(db.charted,v=>.01*v),faces:partFaces,ids,skin:H})
  }
  const faceName=id=>isPerson(id)?'Fitted to photo':undefined
  const gauges=measurements({...db,markers:db.gauged}),mirrorVertex=Object.assign(id=>db.mirror[id],{place:db.place})
  const own=Object.fromEntries(Object.entries(groups).map(([name,rows])=>[name,rows.map(([id,...row])=>[db.place(id),...row])]))
  const features={groups:own,curves:Object.fromEntries(Object.entries(curves).map(([name,rows])=>[name,rows.map(row=>row.map(db.place))])),
    definition:new Map(Object.values(own).flat().map(([id,label,r])=>[id,{label,r}]))}
  const likeness=createLikeness({db,expression,published,layout,joints:toolJoints})
  return {
    likeness,
    // The name of a face that is on no card, but that a project can wear or blend with.
    faceName,unlisted(settings){
      const blended=[settings,...(settings.appliedBlends??[])].flatMap(step=>Object.values(step.blend??{}).flat())
      return Object.fromEntries([settings.preset,...blended.map(source=>source?.preset)].flatMap(id=>faceName(id)?[[id,{label:faceName(id)}]]:[]))
    },
    place:db.place,features,sites:db.sites,offset,vertexCount:H,chart,skin,vertexOf:at,eyeOrigins:drawnCentres.map((centre,h)=>eyeballs.origin(h,centre)),frameVertices:db.frameVertices,ids,
    controls,presets:{neutral:presets.neutral},nativePresets,cards:{neutral:{label:'Neutral',thumb:'gnm-neutral'},...nativePresets},expressions,expressionPresets,teethControls,rawControls:channels,mappedExpressions,bakeInputs:settings=>[performanceSettings(settings)],
    lids:lashRows,lidTint:margins.tint,lips:[vermilion.upper,vermilion.lower].map(row=>row.map(at)),lipSeam:[contact.upper,contact.lower].map(row=>row.map(at)),mesh:{anchor:chart,triangles:skinFaces},guarded,
    precisionOffset:precision.offset,facePreview:head=>({levels:fields.get(head?.anchor)}),...listing,stroke,
    enableCreator:async()=>{},enablePicking,get picker(){return picker},transformInfo,direct:true,
    editRegion:(h,before,mark,field,value,soft)=>applyTransformEdit(db,identity,h,before,mark,field,value,soft),
    mirrorVertex,canDetail:id=>id>=0&&id<H&&db.mask[id]>=.9,
    apply,hasIdentity:id=>Object.hasOwn(allPresets,id)||!!nativeIdentity(db,id),
    livePose,neutral,
    measure:m=>gauges({positions:skin(m.positions)})
  }
}
