// The GNM body as a Humanoit engine. Geometry, shape and twist follow the
// published Apache 2.0 model; the foot, the editor skeleton and the controls
// are Humanoit's own.
import asset from './foot-asset.json' with {type:'json'}
import {unpackArchive} from './format.js'
import {openEyes} from './head/open-eyes.js'
import {shapeCheeks} from './head/cheek-form.js'
import {shapeGnm,skinVertices} from './model.js'
import {bindSkin,bindFrames} from './rig.js'
import {limbWeights} from './limbs.js'
import {canonicalGeometry} from './canonical.js'
import {createShaper} from './shape.js'
import {solverOf} from './solver.js'
import {settlePose} from './refine.js'
import {handAngles,yieldFingers} from './hands.js'
import {createExtremities} from '../extremities/index.js'
import {controlsFor} from '../extremities/controls.js'
import {footResidualRevision} from '../extremities/foot-residual.js'
import {configure} from '../posing/poses.js'
import {prepareFootLock} from '../posing/legs.js'
import {poses} from './poses.js'
import {faceChart} from './face.js'
import {skinAppearance} from './appearance.js'
import {nailFit} from './nails.js'
import {normals,topology} from '../math/mesh.js'
import {createGnmHead} from './head/index.js'
import {createPlayer} from './player.js'
import {packPortrait,portraitSurface} from './portrait.js'
import {tileLayout} from './layout.js'
import {chestTips,createBodySculpt} from './sculpt.js'
import {bodyLandmarks,bodyLookup} from './landmarks.js'
import {localNormals} from '../extremities/local-normals.js'
import {correctives,createWearer} from './wearer.js'
import {packHead} from '../head/places.js'
import {createAssembly,trimExport} from './export.js'
import {controlFor,regionControls,regionPicker} from './regions.js'
import {footBinding} from './foot-study.js'
import {blendWeights} from './blend-weights.js'

function createGnmBody(source){
  const data=shapeCheeks(openEyes(source))
  const rig=bindSkin(data,asset)
  const {mesh,skeleton,offsets,jointIds,weights}=rig
  const joints=skeleton.joints,count=joints.length
  const jointNames=joints.map(j=>j.name),parents=Int32Array.from(joints,j=>j.parent)
  const shaper=createShaper(data)
  const skin={offsets,jointIds,weights}

  // Editor joint positions for a shaped published mesh.
  function jointPositions(shaped){
    const footJoints=mesh.footJoints(shaped.positions)
    const out=new Float32Array(3*count),done=new Uint8Array(count)
    const place=i=>{
      if(done[i])return
      const joint=joints[i]
      const at=joint.at
      if(footJoints[joint.name])out.set(footJoints[joint.name],3*i)
      else if(Array.isArray(at)){
        const [a,b]=at.slice(0,2).map(name=>skeleton.index.get(name))
        place(a);place(b)
        for(let c=0;c<3;c++)out[3*i+c]=out[3*a+c]+(out[3*b+c]-out[3*a+c])*at[2]
      }else if(joint.follow>=0){
        place(joint.follow)
        out.copyWithin(3*i,3*joint.follow,3*joint.follow+3)
      }else if(joint.control>=0)out.set(shaped.joints.subarray(3*joint.control,3*joint.control+3),3*i)
      done[i]=1
    }
    for(let i=0;i<count;i++)place(i)
    return out
  }
  function restFor(values){
    const {identity,expression}=shaper.coefficients(values)
    const shaped=shapeGnm(data,identity,expression.some(Boolean)?expression:null)
    const positions=mesh.apply(shaped.positions),centers=jointPositions(shaped)
    let floor=Infinity
    for(let i=1;i<positions.length;i+=3)floor=Math.min(floor,positions[i])
    for(let i=1;i<positions.length;i+=3)positions[i]-=floor
    for(let i=4;i<centers.length;i+=3)centers[i]-=floor
    const frames=bindFrames(skeleton,centers)
    const rotations=new Float32Array(4*count)
    frames.forEach((q,i)=>q.toArray(rotations,4*i))
    const measured=shaper.values(shaped,values)
    return {positions,joints:centers,rotations,values:measured,stature:measured.height,published:shaped}
  }
  // The body sculpt moves the skin and the joints together. The bones follow the joints, and
  // the measurements are taken again on the vertices the tapes were laid on.
  function sculptRest(rest,detail){
    const {positions,joints:centers,...tissue}=sculpt(rest,detail)
    if(positions===rest.positions)return rest
    const published={positions:rest.published.positions.slice(),joints:rest.published.joints.slice()}
    const carry=(to,id,from,before,i)=>{for(let c=0;c<3;c++)to[3*id+c]+=from[3*i+c]-before[3*i+c]}
    for(const [id,i] of chart.bodyIds)carry(published.positions,id,positions,rest.positions,i)
    joints.forEach(({control},i)=>{if(control>=0)carry(published.joints,control,centers,rest.joints,i)})
    const rotations=new Float32Array(4*count)
    bindFrames(skeleton,centers).forEach((q,i)=>q.toArray(rotations,4*i))
    const values=shaper.values(published,rest.values)
    return {...rest,...tissue,positions,joints:centers,rotations,values,stature:values.height}
  }

  const neutral=restFor({})
  const canonical=canonicalGeometry(rig,neutral.positions,neutral.joints)
  const chart=faceChart(data,mesh,neutral.positions)
  // Eyes, teeth and tongue are drawn on their own: see src/portrait.
  const apart=new Set(['eyes','upper_teeth_and_gums','lower_teeth_and_gums','tongue'].flatMap(name=>chart.group(name)))
  const drawn=(_,k)=>!apart.has(mesh.triangles[k-k%3])
  const triangles=mesh.triangles.filter(drawn),coordinates=mesh.coordinates.filter((_,k)=>drawn(_,k>>1))
  if(data.shade?.length!==3*mesh.firstLid)throw Error('This GNM body was prepared for another foot. Install it again.')
  const shade=Uint8ClampedArray.from(mesh.settleLids(Float32Array.from({length:3*mesh.count},(_,k)=>data.shade[k]??0)))
  const baseIndex=Uint32Array.from({length:mesh.count},(_,i)=>i)
  // The hands and feet in the stance and the span that the finger and toe tools were made for.
  const digitBody={
    anchor:canonical.anchor,jointBase:canonical.jointBase,jointRotation:neutral.rotations,
    jointNames,parents,offsets,jointIds,weights,triangles,topology:topology(mesh.count,triangles),
    vertexCount:mesh.count,baseIndex,fingerHinges:true
  }
  const resting={anchor:neutral.positions,jointBase:Float32Array.from(neutral.joints,v=>v*100),
    jointRotation:neutral.rotations,jointNames,offsets,jointIds}
  const {nailMask,nailBeds,nailTone}=nailFit(resting,mesh,asset)
  digitBody.nailMask=nailMask
  digitBody.neutral=resting
  const areas=limbWeights(rig,neutral),sculpt=createBodySculpt({...digitBody,regions:areas})
  const digits=createExtremities(digitBody)
  const hands=(settings,manual)=>handAngles(settings,settings?digits.angles(settings,undefined,'a'):undefined,manual)
  const angles=configure(digitBody),lock=prepareFootLock(digitBody)

  // For the tools that pose the hands themselves: with what a body pose gives way to the controls
  // already taken off the angles, because nothing holds that pose back there.
  function digitAngles(settings,base,poseId='a',amount){
    const hand=hands(settings,base??undefined),bent=new Float64Array(9*count)
    angles(bent,poseId,{angles:hand.angles,amount},neutral)
    const kept=bent.slice(),out={...hand.angles}
    yieldFingers(kept,jointNames,hand)
    for(const name of Object.keys(hand.hold)){
      const k=9*skeleton.index.get(name)+3
      out[name]=[0,1,2].map(c=>(out[name]?.[c]??0)+(kept[k+c]-bent[k+c])*180/Math.PI)
    }
    return out
  }
  const normal=new Float32Array(3*mesh.count)
  // The triangles of the published vertices. The ones between follow them.
  const quads=Uint32Array.from({length:mesh.quads.length*1.5},(_,k)=>mesh.quads[4*Math.floor(k/6)+[0,1,2,0,2,3][k%6]])
  const createSolver=solverOf({rig,asset,neutral,quads,angles,lock})
  const {pose,palette,bind,world}=createSolver()

  // The outer vertices of the published right and left eyeball.
  const eyes={sides:[[-1,'eye_r'],[1,'eye_l']].map(([side,name])=>
    ({side,joint:skeleton.index.get(name),ids:chart.group('eye_exteriors').filter(i=>side*neutral.positions[3*i]>0)}))}
  const head=createGnmHead({data,place:chart.place,bodyIds:chart.bodyIds,anchor:neutral.positions,triangles:quads,jointNames,joints:neutral.joints,eyes})
  const layout=tileLayout({triangles,coordinates,count:mesh.count,point:chart.pointOf,publishedPoint:id=>chart.pointOf(chart.bodyIds.get(id))})
  const eyeJoints=eyes.sides.map(({joint})=>joint).reverse()
  // The gaze turns each eye on top of the pose of the head.
  function aim(m,rest,eyes){
    eyes.forEach((gaze,h)=>{
      const i=eyeJoints[h],bound=bind[i].fromArray(rest.rotations,4*i).normalize()
      world[i].fromArray(m.rotations,4*i).multiply(bound.clone().conjugate()).multiply(gaze).multiply(bound).toArray(m.rotations,4*i)
    })
  }

  // While only the face changes, as in a drag, the rest of the body keeps its finished
  // pose. The head block is skinned again with the bones of that pose.
  const headBlock=(ids=>[Math.min(...ids),Math.max(...ids)+1])(head.ids)
  const eyeSet=new Set(eyeJoints),poseParts=['positions','joints','rotations']
  const store={palette:palette.slice(),normals:normal.slice()}
  let settled,shadeHead
  function finishPose(rest,poseId,opts,key){
    const still=settled?.key===key&&rest.joints.every((v,k)=>v===settled.restJoints[k]||eyeSet.has(Math.floor(k/3)))
    if(!still){
      const out=digits.finish(pose(rest,poseId,opts),opts.digits,{rest,ground:opts.ground!==false,footContact:opts.footContact})
      normals(out.positions,triangles,normal)
      settled=rest.head&&{key,restJoints:rest.joints,out}
      if(settled){
        store.palette.set(palette);store.normals.set(normal)
        for(const name of poseParts)(store[name]??=out[name].slice()).set(out[name])
      }
      return out
    }
    const {out}=settled
    // The caller may have written another pose into the shared buffers.
    palette.set(store.palette)
    for(const name of poseParts)out[name].set(store[name])
    skinVertices(skin,palette,rest.positions,out.positions,...headBlock)
    settlePose(mesh.refined,rest.positions,skin,palette,out.positions,mesh.lidStart)
    for(const i of eyeJoints){
      const j=12*i,k=3*i,[x,y,z]=rest.joints.subarray(k,k+3)
      for(let c=0;c<3;c++)out.joints[k+c]=palette[j+4*c]*x+palette[j+4*c+1]*y+palette[j+4*c+2]*z+palette[j+4*c+3]
    }
    shadeHead??=localNormals(mesh.count,triangles,[Array.from(head.ids,i=>({i})),Array.from({length:mesh.count-mesh.firstLid},(_,n)=>({i:mesh.firstLid+n}))])
    shadeHead(out.positions,store.normals,normal)
    return out
  }

  const understood=['digits','amount','poseOffsets','translations','angles','detail','head','ground','footContact','inspectTeeth',
    'posePreview','lockFeet']
  let shapeKey='',shaped,detailKey,sculpted,faceKey='',faced,digitKey='',digitRest
  function evaluate(values={},poseId='relaxed',given={}){
    // What the caller asks of other bodies must not look like a change of the pose.
    const options=Object.fromEntries(understood.filter(key=>given[key]!==undefined).map(key=>[key,given[key]]))
    const key=JSON.stringify(values)
    if(key!==shapeKey){
      shaped=restFor(values);shapeKey=key;detailKey=undefined
    }
    const detail=JSON.stringify(options.detail??null)
    if(detail!==detailKey){
      sculpted=options.detail?sculptRest(shaped,options.detail):shaped
      detailKey=detail;faceKey=''
    }
    const face=JSON.stringify([options.head??null,!!options.inspectTeeth,!!options.posePreview?.face])
    if(face!==faceKey){
      faced=options.head?head.apply(sculpted,options.head,!!options.inspectTeeth,options.posePreview?.face):sculpted
      if(options.head)mesh.settleLids(faced.positions)
      faceKey=face;digitKey=''
    }
    const digitShape=['left','right'].map(side=>controlsFor(options.digits,side,'shape'))
    const sculptKey=JSON.stringify([digitShape,digitShape.some(c=>c?.footResidual)?footResidualRevision:0])
    if(sculptKey!==digitKey){
      digitRest=options.digits?digits.sculpt(faced,options.digits):faced
      digitKey=sculptKey
    }
    const rest=digitRest
    const opts={...options,...hands(options.digits,options.angles)}
    const {head:_h,inspectTeeth:_i,posePreview:_p,detail:_d,...stance}=options
    const out=finishPose(rest,poseId,opts,JSON.stringify([shapeKey,detailKey,sculptKey,poseId,stance,options.head?.scale,options.head?.neckFit]))
    if(rest.head)aim(out,rest,rest.head.eyes)
    return {...out,normals:normal,digits:options.digits,head:rest.head,rest,restPositions:rest.positions,restJoints:rest.joints,
      restRotations:rest.rotations,values:rest.values,samples:tapes,stature:rest.stature}
  }
  head.skinRanges=[[head.offset,head.offset+head.vertexCount],[mesh.firstLid,mesh.count]]
  const portrait=portraitSurface(head),{play,refit}=createPlayer({head,jointNames,mesh,portrait})
  Object.assign(head,{player:play,refit})
  const bust=chestTips(neutral.positions),landmarks=bodyLandmarks({positions:neutral.positions,joints:neutral.joints,jointNames,tips:bust,
    limbs:areas.bicep.map((v,i)=>v+areas.forearm[i]+areas.hand[i]>.5),
    sites:Object.fromEntries(Object.entries(head.sites).map(([name,id])=>[name,id+head.offset]))})
  // The loops that the girths are measured along, as samples of published vertices.
  const sample=i=>[i,i,i,1,0,0],samples=ids=>ids.map(v=>sample(chart.bodyIds.get(v)))
  // Garments are cut to the waist under its MetaHuman number.
  const tapes={4:samples(shaper.waistline),...Object.fromEntries(Object.entries(shaper.tapes).map(([id,{ids}])=>[id,samples(ids)]))}
  // The published soles are gone from this body. It stands on its own feet.
  const height=i=>neutral.positions[3*i+1]
  tapes.height.unshift(sample(baseIndex.reduce((low,i)=>height(i)<height(low)?i:low)))
  const limbJoints=Object.fromEntries(jointNames.flatMap((name,i)=>skeleton.limbs[i]===name?[]:[[name,skeleton.limbs[i]]]))
  const contours={2:{vertex:bust},...Object.fromEntries(Object.entries(shaper.tapes).map(([id,{type}],i)=>[id,{type,left:i%2===0}]))}
  const body={
    engine:'gnm',head,portrait,eyes,anchor:resting.anchor,jointBase:resting.jointBase,jointRotation:resting.jointRotation,
    jointNames,parents,offsets,jointIds,weights,triangles,...layout,vertexCount:mesh.count,
    topology:digitBody.topology,regions:areas,place:bodyLookup(landmarks,head),contours,controls:shaper.controls,poses,evaluate,createPoser:()=>createSolver().pose,
    // Numbers for the workers of the baked motions. See motion-worker.js.
    limbJoints,packed(){return {limbJoints,portrait:packPortrait(this),head:packHead(head)}},
    ...createWearer({jointNames}),assemble:createAssembly({head,baseIndex:layout.baseIndex,jointNames}),trimExport,controlFor,regionControls,regionAt:regionPicker({head,coarseOf:mesh.coarseOf,offsets,jointIds,limbs:skeleton.limbs}),
    // The blend pad works without the MetaHuman solver.
    native:{blendWeights},correctives,
    footBinding(){return footBinding(this)},
    nailMask,nailBeds,digitBody,digitAngles,
    data,mesh
  }
  // Not enumerable, because a worker that poses a copy of the body has no use for it.
  let appearance
  return Object.defineProperty(body,'appearance',{get:()=>appearance??=skinAppearance({rig,rest:neutral,canonical,triangles,shade,nailTone,chart,head})})
}

export function loadGnmBytes(bytes){return createGnmBody(unpackArchive(bytes))}
