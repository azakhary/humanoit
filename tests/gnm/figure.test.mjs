import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync,readFileSync} from 'node:fs'
import {Worker} from 'node:worker_threads'
import {Vector3} from 'three'
import {addonPath} from '../../services/addon-path.mjs'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {project,calculate} from '../../src/app/models.js'
import {bodyControls} from '../../src/app/auto-align/controls.js'
import {poseDrag} from '../../src/posing/ik.js'
import {surveyReport} from '../../src/survey/index.js'
import {validateRig} from '../../src/rig/schema.js'
import {packPortrait,wearSkin} from '../../src/gnm/portrait.js'
import {createWardrobe,wardrobeItems} from '../../src/wardrobe/index.js'
import {waistHeight} from '../../src/clothing/pattern-fit.js'
import {animeAttachment} from '../../src/portrait/anime.js'
import {plantFacialRoots} from '../../src/portrait/facial-roots.js'
import {footTopology} from '../../src/extremities/foot-residual.js'
import {createExtremities} from '../../src/extremities/index.js'
import {poserOf} from '../../src/posing/index.js'
import {animateIdentity} from '../../src/motion/frame.js'
import {footTests} from '../../src/motion/foot-tests.js'
import {fitKey} from '../../src/clothing/drape.js'
import {bodyPlaces} from '../../src/head/places.js'
import {reviewFrame} from '../../src/automation/review-capture.js'
import {measurementReport} from '../../src/app/measurement-report.js'
import {bodyInputs} from '../../src/wizard/body.js'
import {normalizeProject} from '../../src/app/storage.js'
import {digitPresets} from '../../src/extremities/controls.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file))
function person(edit={}){
  const s=Object.assign(project(undefined,'gnm'),edit),m=calculate(body,s)
  return {s,m:{...m,positions:m.positions.slice(),joints:m.joints.slice(),values:{...m.values}}}
}
const study=addonPath('footsie2-gnm/gnm-binding.json'),unfitted=skip||!existsSync(study)&&'Footsie 2 is not fitted to this body.'
const depth=(m,name)=>m.joints[3*body.jointNames.indexOf(name)+2]

// The hinge of a limb once followed the axes of the Momentum rig, and a lifted foot
// folded the knee backwards.
test('a lifted foot brings the knee forward and a lifted hand the elbow back',{skip},()=>{
  for(const [chain,side] of [[['thigh_l','calf_l','foot_l'],1],[['upperarm_l','lowerarm_l','hand_l'],-1]]){
    const {s,m}=person()
    poseDrag({body,s,model:calculate(body,s)},chain[2])(s,new Vector3(0,.18,0))
    const bend=side*(depth(calculate(body,s),chain[1])-depth(m,chain[1]))
    assert.ok(bend>.02,chain[1]+' moved '+bend.toFixed(3))
  }
})

// The twist joint in the upper arm was left out of the mask of the arm, and a sleeve or a soft arm
// ended in the middle of it.
test('every joint of a limb counts towards its mask',{skip},()=>{
  const {jointNames,offsets,jointIds,limbJoints,regions}=body,limbs={upperarm:'bicep',lowerarm:'forearm',thigh:'thigh',calf:'calf'}
  for(let i=0;i<body.vertexCount;i++){
    const name=jointNames[jointIds[offsets[i]]],mask=limbs[(limbJoints[name]??name).slice(0,-2)]
    if(mask)assert.ok(regions[mask][i]>.3,name+' at '+i)
  }
})

// A sculpt works on the rest shape. Carried over in the wrong vertex order it tears the
// skin, and without a new measurement the sliders describe another body.
test('a sculpted waist stays at the waist and is measured again',{skip},()=>{
  const {m}=person(),{m:shaped}=person({detail:{proportions:{waist:-30},proportionVersion:2}})
  assert.ok(m.values.waist-shaped.values.waist>2)
  assert.ok(Math.abs(m.values.calf-shaped.values.calf)<.1)
  for(let i=0;i<m.positions.length;i+=3){
    const move=Math.hypot(...[0,1,2].map(c=>shaped.positions[i+c]-m.positions[i+c]))
    if(move>.004)assert.ok(Math.abs(body.anchor[i+1]-1.07)<.35,'the skin at '+body.anchor[i+1].toFixed(2)+' m moved')
  }
})

// The survey names no vertex of its own, so a landmark on a wrong part of the body would
// only show as a strange number in the Measure panel.
test('the standing survey agrees with the measurements of a small and a large body',{skip},()=>{
  for(const targets of [{height:154,weight:48},{height:190,weight:95}]){
    const {m}=person({targets}),rows=new Map(surveyReport(body,m).map(r=>[r.id,r.value]))
    assert.ok(Math.abs(rows.get(12)-10*m.values.height)<8,'stature')
    assert.ok(Math.abs(rows.get(85)-10*m.values.hips)<30,'hip girth')
    const heights=['suprasternal 93','waist 106','crest 73','trochanter 100','knee 87','ankle 90'].map(k=>rows.get(+k.split(' ')[1]))
    heights.forEach((y,i)=>i&&assert.ok(heights[i-1]-y>40,'row '+i+' of '+heights))
    assert.ok(rows.get(30)>.17*rows.get(12)&&rows.get(30)<.25*rows.get(12),'acromial breadth')
  }
})

// The names of the Momentum controls once left the limbs and the torso of a photo unfitted.
test('a photo fits every girth and length that the GNM body offers a control for',{skip},()=>{
  const {s,m}=person()
  const marks=[11,12,13,14,15,16,23,24,25,26,27,28].map(key=>({key}))
  const spans=['torso.2','torso.6','torso.95','arm_l','forearm_l','thigh_l','calf_l'].map(region=>({region}))
  const fitted=bodyControls({body,bounds:[]},s,m,[{marks,spans}]).params.map(p=>p.id)
  assert.deepEqual(fitted.sort(),['armLength','calf','chest','hips','legLength','shoulders','thigh','torso','upperArm','waist'])
})

test('a bake worker receives a portrait it can pass on and dress',{skip},()=>{
  const portrait=structuredClone(packPortrait(body)),{m}=person()
  const {positions}=wearSkin(portrait)({head:m.head,positions:m.positions})
  assert.equal(positions.length,portrait.anchor.length)
  assert.equal(positions[0],m.positions[3*body.head.offset])
})

// A browser gives a worker about half the stack of a page. A spread of all vertices filled it,
// and no imported motion played.
test('a worker with a small stack opens the GNM body',{skip},async()=>{
  const code=`import {parentPort} from 'node:worker_threads'
    import {readFileSync} from 'node:fs'
    import {loadGnmBytes} from ${JSON.stringify(new URL('../../src/gnm/index.js',import.meta.url))}
    parentPort.postMessage(loadGnmBytes(readFileSync(${JSON.stringify(file)})).vertexCount)`
  const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(code)),{resourceLimits:{stackSizeMb:.5}})
  const [count]=await once(worker,'message')
  assert.equal(count,body.vertexCount)
})

// A worker, a side view and a comparison each pose the body while the viewport shows it.
test('a second poser leaves the pose on screen alone',{skip},()=>{
  const m=calculate(body,project(undefined,'gnm')),shown=m.positions.slice()
  const other=body.createPoser()(m.rest,'t',{detail:{},angles:{upperarm_l:[0,20,0]}})
  assert.notEqual(other.positions,m.positions)
  assert.deepEqual(m.positions,shown)
})

// The tools that pose hands and feet themselves took MetaHuman's angles for this hand and folded its
// knuckles twice: a picture of a fist held the fingers 45 mm open, and a foot clip opened the hands.
const neutral=()=>({positions:body.anchor,joints:Float32Array.from(body.jointBase,v=>.01*v),rotations:body.jointRotation})
const grips=[{grip:100},{pinch:80},{}].map(set=>({left:{...set},right:{...set}}))
test('the hands in a preset picture, a review picture and a foot clip are those of the editor',{skip},()=>{
  const gap=(a,b,only)=>{
    let most=0
    for(let i=0;i<a.length;i+=3)if(!only||only[i/3]>.99)most=Math.max(most,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]))
    return most
  }
  // The loaded soles of the clip let the whole body down by some millimetres.
  const wrist=3*body.jointNames.indexOf('hand_l')+1
  for(const digits of grips){
    const shown=body.evaluate({},'a',{digits,ground:false}).positions.slice(),limbs=createExtremities(body),rest=limbs.sculpt(neutral(),digits)
    assert.ok(gap(limbs.finish(poserOf(body)(rest,'a',{angles:limbs.angles(digits,null,'a'),ground:false}),digits,{rest}).positions,shown)<1e-4)
    const {s,m}=person({digits,pose:'relaxed'}),{positions,joints}=animateIdentity(body,m,s,footTests.FootStand).pose(0),lower=m.joints[wrist]-joints[wrist]
    assert.ok(gap(positions.map((v,k)=>k%3===1?v+lower:v),m.positions,body.regions.hand)<1e-4)
  }
  // A review picture shows the open hand.
  const {s,m}=person({pose:'relaxed',digits:{left:{},right:{}}})
  assert.ok(gap(reviewFrame({body,model:m,s},'body').positions,person({...s,pose:'t'}).m.positions,body.regions.hand)<1e-4)
})

// The angles of a clip hold the whole hand. Kept as edits of the pose, they came on top of the resting
// curl of this hand and closed it by up to 45 mm.
test('a kept frame of a motion has the hands of the motion',{skip},()=>{
  const {s,m}=person(),clip={body:true,external:true,length:1,sampler:()=>()=>({}),bind:()=>(time,d)=>d.fill(0)}
  const actor=animateIdentity(body,m,s,clip),{poseEuler}=actor.pose(0),played=poseEuler.slice()
  actor.apply(s)
  const kept=calculate(body,s).poseEuler
  for(const name of ['index_01_l','index_02_l','pinky_01_r'])for(let c=0,k=3*body.jointNames.indexOf(name);c<3;c++)
    assert.ok(Math.abs(kept[k+c]-played[k+c])<1e-6,name)
})

// Sitting on the heels sets no angle for a hand. This one is straight at rest and bent backwards.
test('the fingers stay curled while the body sits on its heels',{skip},()=>{
  const {s,m}=person({pose:'relaxed'}),{poseEuler}=animateIdentity(body,m,s,footTests.FootKneel).pose(0)
  for(const name of ['index_01_l','middle_02_l','pinky_01_r']){
    const k=3*body.jointNames.indexOf(name)+2
    assert.ok(Math.abs(poseEuler[k]-m.poseEuler[k])<1e-6,name)
  }
})

// The lock of a stance levels the soles. Told nothing of the turn of an ankle, it took the turn for an
// uneven floor and bent the knee by 40 degrees.
test('a pointed foot leaves the knee of a locked stance alone',{skip},()=>{
  const knee=digits=>body.evaluate({},'contrapposto',{digits}).poseEuler[3*body.jointNames.indexOf('calf_l')+2]*180/Math.PI
  assert.ok(Math.abs(knee({left:{...digitPresets.pointed.values},right:{}})-knee({left:{},right:{}}))<20)
})

// The photo fit moved a girth that somebody had typed, and reported that it had kept it.
test('a photo leaves the typed measurements of a GNM body alone and marks its own',{skip},()=>{
  const targets={height:172,chest:101},{s,m}=person({targets})
  const marks=[11,12].map(key=>({key})),spans=['torso.2','torso.6'].map(region=>({region}))
  const fit=bodyControls({body,bounds:[]},s,m,[{marks,spans}])
  assert.deepEqual(fit.params.map(p=>p.id).sort(),['shoulders','waist'])
  const next=fit.change([5,5]),saved=normalizeProject(JSON.parse(JSON.stringify(next)))
  assert.deepEqual(bodyInputs(saved).pins,['body.height','body.chest'])
  assert.deepEqual(Object.keys(saved.fitTargets).sort(),['shoulders','waist'])
})

// The head is only a part of this mesh. Its points were looked up from the first vertex of the body.
test('the face points of a measurement report lie on the face',{skip},()=>{
  const {s,m}=person(),{landmarks}=measurementReport({body,s,model:m,bounds:{}}),neck=1000*m.joints[3*body.jointNames.indexOf('neck_01')+1]
  const face=landmarks.filter(({id})=>id.startsWith('face.'))
  assert.ok(face.length>50)
  assert.deepEqual(face.filter(({y})=>y<neck).map(({label})=>label),[])
})

// A bake holds the face it was made with, so a tooth edit that kept its key ended the preview.
test('a tooth edit asks for a new bake of a motion',{skip},()=>{
  const key=length=>JSON.stringify(body.head.bakeInputs({head:{teeth:{length}}}))
  assert.notEqual(key(0),key(20))
})

// Shapes and DNA of a rig are fitted with MetaHuman data. A GNM project that asked for them
// could not be opened again.
test('a GNM project keeps a rig of joints and no other',()=>{
  const rigged=rig=>validateRig({engine:'gnm',attachments:{},rig:{signature:'0'.repeat(64),...rig}})
  assert.doesNotThrow(()=>rigged({version:2,mode:'joints'}))
  assert.throws(()=>rigged({version:2,mode:'shapes'}),/Unsupported/)
  assert.throws(()=>rigged({version:1,mode:'joints'}),/Unsupported/)
})

// Hair hangs in the frame of the reference head. With the height of the body in it, a bob
// floated over the crown of a short person and covered the eyes of a tall one.
test('the head keeps its place in the reference frame when the body grows',{skip},()=>{
  const crown=3*body.head.sites.crown+1
  for(const height of [155,200]){
    const {m}=person({targets:{height}})
    assert.ok(Math.abs(m.head.surface.anchor[crown]-body.portrait.anchor[crown])<.012,height+' cm: '+m.head.surface.anchor[crown])
  }
})

// Built-in clothes read measurements by the number of the MetaHuman control and find the
// head by its height. Anything missing there makes the cloth vanish.
test('every built-in garment has a shape on the GNM body, and the skirts sit at its waist',{skip},()=>{
  const {m}=person(),wardrobe=createWardrobe(body)
  for(const slot of ['outer','bottom','head'])for(const {id} of wardrobeItems[slot].slice(1)){
    wardrobe.update(m,{...project(undefined,'gnm').look,clothing:true,outer:'none',bottom:'none',head:'none',[slot]:id})
    const cloth=wardrobe.group.children[0].geometry.attributes.position.array
    assert.ok(cloth.length>0&&cloth.every(Number.isFinite),id)
  }
  const waist=waistHeight(m),spine=m.joints[3*body.jointNames.indexOf('spine_01')+1]
  assert.ok(waist>spine&&waist<spine+.2,'waist at '+waist.toFixed(3))
})

// The head of this body lies among its other vertices. Read as the first 24,049 of them, it hid the
// torso from a skirt, which kept its old cut on another waist.
test('a skirt and a shirt are cut again for a sculpted waist and not for a longer nose',{skip},()=>{
  const {restPositions:base}=body.evaluate({},'a',{head:{}}),waist=body.evaluate({},'a',{head:{},detail:{proportions:{waist:-30},proportionVersion:2}}).restPositions
  const nose=base.slice()
  nose[3*body.place(bodyPlaces.noseTip)+2]+=.01
  for(const type of ['skirt','shirt']){
    const key=rest=>fitKey(rest,body,{type})
    assert.notEqual(key(waist),key(base))
    assert.equal(key(nose),key(base))
  }
})

// A playback reuses one frame, moves its joints and drops the refined skin of a pressed
// frame. Cuffs once stayed where they were first put on.
test('a garment follows a frame that is moved in place',{skip},()=>{
  const {m}=person(),wrist=3*body.jointNames.indexOf('hand_l'),neck=3*body.jointNames.indexOf('neck_01')
  m.refinement={}
  const before=body.dressed(m),at=before.joints.slice()
  delete m.refinement
  for(let i=0;i<m.joints.length;i+=3)m.joints[i]+=.3
  const after=body.dressed(m)
  for(const i of [wrist,neck])assert.ok(Math.abs(after.joints[i]-at[i]-.3)<1e-5)
  assert.ok(!('refinement' in after))
  assert.equal(body.dressed(after),after)
})

// The illustrated head replaces the head of the body, which begins at vertex 0 only on MetaHuman.
test('the neck of the anime face closes on the GNM body',{skip},()=>{
  const {s,m}=person(),anime=animeAttachment(body)
  anime.update(m,s.look)
  const neck=anime.group.getObjectByName('Anime neck').geometry.attributes.position.array
  assert.ok(neck.length&&neck.every(Number.isFinite))
})

// Behind the jaw a photo beard grows up to the earlobe, which each body has at its own vertex.
test('the beard of a photo reaches behind the jaw of the GNM head',{skip},()=>{
  const behind=roots=>roots.filter(({position:{x,z}})=>Math.abs(x)>.038&&z<.026).length
  assert.ok(behind(plantFacialRoots(body.portrait,false,true).beard)>1000)
  assert.equal(behind(plantFacialRoots(body.portrait).beard),0)
})

// The converter once read the colours beside their map, and the study left the skin of these feet as it was.
// It colours about a quarter of a foot.
test('the Footsie 2 study colours the skin of both feet',{skip:unfitted},()=>{
  const pigment=readFileSync(addonPath('footsie2-gnm/gnm-complexion.bin')),p=body.anchor
  for(const sign of [1,-1]){
    let feet=0,coloured=0
    for(let i=0;i<body.vertexCount;i++)if(sign*p[3*i]>0&&p[3*i+1]<.1){
      feet++
      coloured+=pigment.subarray(4*i,4*i+3).some(v=>v!==128)
    }
    assert.ok(coloured>.2*feet,coloured+' of '+feet)
  }
})

// The study was once converted for an earlier foot mesh. It was then left out without an error.
test('the Footsie 2 study is fitted to the feet this body has now, without a step in the skin',{skip:unfitted},()=>{
  const fit=JSON.parse(readFileSync(study,'utf8')),{offsets,neighbors}=body.topology
  assert.equal(fit.topology,footTopology(body),'Run scripts/gnm/fit-footsie.mjs again.')
  for(const side of ['left','right']){
    const curve=new Map(fit[side].toeBase.records.map(({k,x})=>[k/3,x]))
    for(const [i,x] of curve)for(let n=offsets[i];n<offsets[i+1];n++)
      assert.ok(Math.abs(x-(curve.get(neighbors[n])??0))<.35,side+' vertex '+i)
  }
})

// The cached sculpt was only made again for a value of one side, so a slider that moves both hands
// or both feet did nothing until something else changed.
test('a change to both hands or both feet at once shows on the body',{skip},()=>{
  const at=digits=>body.evaluate({},'relaxed',{digits:{left:{},right:{},...digits},head:{}}).restPositions.slice(),plain=at({})
  for(const digits of [{palmWidth:40},{forefootWidth:40}]){
    const moved=side=>at(digits).reduce((most,v,k)=>side*plain[k-k%3]>0?Math.max(most,Math.abs(v-plain[k])):most,0)
    for(const side of [1,-1])assert.ok(moved(side)>.0005,JSON.stringify(digits)+' moves '+(1000*moved(side)).toFixed(2)+' mm')
  }
})
