// Needs the converted body from the private asset pack, like the other GNM tests.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Triangle,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {addonPath} from '../../services/addon-path.mjs'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {faceSettings} from '../../src/head/catalog.js'
import {startCamera} from '../../src/gnm/likeness/camera.js'
import {unpackArchive} from '../../src/gnm/format.js'
import {beside} from '../../src/gnm/likeness/marks.js'
import {normal,readPeople} from '../../src/gnm/likeness/people.js'
import {decodePerson,encodePerson,eyeNames,pointCount,shapeCount} from '../../src/gnm/likeness/person.js'
import {project,solvePerson} from '../../src/gnm/likeness/solve.js'
import {settle} from '../../src/gnm/likeness/surface.js'
import {normals} from '../../src/math/mesh.js'
import {wearPerson} from '../../src/gnm/photo/person-scopes.js'
import {onScaledHead,photoPlacement,scaledCamera} from '../../src/gnm/photo/photo-placement.js'
import {settleOn} from '../../src/gnm/photo/settle-scan.js'
import {cameraForReference} from '../../src/app/reference-camera.js'
import {normalizeProject} from '../../src/app/storage.js'
import {project as newProject} from '../../src/app/models.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file)),head=body?.head
const fitting=addonPath('body/gnm-face.bin'),unfitted=skip||!existsSync(fitting)&&'Photo fitting is not installed.'
const pivot=[0,.052,.024]
// People who differ along each published component alone, women and men alike.
const stored=shapeCount+3*pointCount
const ways=Float32Array.from({length:shapeCount*stored},(_,i)=>+(i%stored===Math.floor(i/stored)))
const people=readPeople({ways,groups:new Float32Array(8*shapeCount)})

test('the photo board looks at the head through the camera the fit found',()=>{
  for(const [angle,yaw] of [['Front',12],['Left',71],['Right',-58],['Photo 4',-23]]){
    const camera=[yaw,-9,6,Math.log(.62),Math.log(.31),.07,-.04],ratio=.8,unit=1000,size=900
    const {height,x,y,camera:lens}=photoPlacement(angle,camera,ratio),view=cameraForReference()(angle,lens,size,size,unit,size/2,size/2)
    for(const p of [[0,0,0],[.03,.05,.09],[-.06,-.08,.02]]){
      const seen=new Vector3(...p).project(view),at=[0,0]
      project(camera,p,at)
      const board=[(1+seen.x)*size/2,(1-seen.y)*size/2],wanted=[size/2+(x+height*at[0])*unit,size/2-(y+height*at[1])*unit]
      assert.ok(Math.hypot(board[0]-wanted[0],board[1]-wanted[1])<.6,angle+': '+board.map(v=>v.toFixed(1))+' instead of '+wanted.map(v=>v.toFixed(1)))
    }
  }
})

test('a photo stays on a head that is scaled',()=>{
  const camera=[14,-9,6,Math.log(.62),Math.log(.31),.07,-.04]
  for(const p of [[0,0,0],[.03,.05,.09],[-.06,-.08,.02]]){
    const [at,scaled]=[[0,0],[0,0]]
    project(camera,p,at);project(scaledCamera(camera,1.2),onScaledHead(p,1.2),scaled)
    assert.ok(300*Math.hypot(at[0]-scaled[0],at[1]-scaled[1])<2.5,at+' became '+scaled)
  }
})

test('a person fitted to a smiling photo has a resting face that does not smile',{skip},async()=>{
  const {likeness}=head,ids=[]
  for(let i=0;i<head.vertexCount;i+=71)if(head.chart[3*i+2]>.03&&head.chart[3*i+1]>1.48)ids.push(body.mesh.kept[head.offset+i])
  const m=body.evaluate({},'relaxed',{head:faceSettings()}),points=likeness.points(ids)
  const base=Float64Array.from({length:3*head.ids.length},(_,k)=>m.restPositions[3*head.ids[Math.floor(k/3)]+k%3])
  const joint=name=>{const j=3*body.jointNames.indexOf(name);return [0,1,2].map(c=>m.restJoints[j+c])},origin=joint('head')
  const view={base,eyeAt:[joint('eye_l'),joint('eye_r')],turn:c=>[0,1,2].map(d=>+(c===d)),frame:p=>p.map((v,k)=>v-origin[k%3]-pivot[k%3])}
  const shape=Float64Array.from({length:shapeCount},(_,k)=>k%3?0:.9*Math.sin(5.1*k)),truth={shape,eyes:{height:-.6}}
  const smile=likeness.channels.map(name=>name.startsWith('mouthCornerPull')?.8:name==='jawOpen'?.2:0)
  const world=view.frame(points.place(base,view.eyeAt,truth,smile)),camera=[8,-4,2,Math.log(.7),Math.log(.4),.02,.01]
  const uv=new Float64Array(2*ids.length),at=[0,0]
  ids.forEach((_,k)=>{project(camera,world,at,0,3*k);uv[2*k]=at[0]+.0015*Math.sin(97*k);uv[2*k+1]=at[1]+.0015*Math.cos(61*k)})
  const sigma=ids.map(()=>.002),weight=ids.map(()=>1),plain=view.frame(points.place(base,view.eyeAt,{shape:[],eyes:{}},smile.map(()=>0)))
  const found=await solvePerson({points,people,view,photos:[{uv,sigma,weight,start:startCamera(plain,uv,sigma,weight)}],options:{channels:likeness.channels}})
  const pull=found.photos[0].values[likeness.channels.indexOf('mouthCornerPullL')]
  assert.ok(pull>.45,'the smile was read as '+pull.toFixed(2)+' of .8')
  const width=person=>{
    const {positions}=likeness.neutral(base,person),i=3*head.sites.mouthCorner,j=3*head.mirrorVertex(head.sites.mouthCorner)
    return 1000*(positions[i]-positions[j])
  }
  assert.ok(Math.abs(width(found)-width(truth))<2.5,'the mouth at rest is '+width(found).toFixed(1)+' mm wide instead of '+width(truth).toFixed(1))
})

// The unshaped head on a resting body, and the centres of its eyes.
function rested(){
  const m=body.evaluate({},'relaxed',{head:faceSettings()})
  return {base:Float64Array.from({length:3*head.ids.length},(_,k)=>m.restPositions[3*head.ids[Math.floor(k/3)]+k%3]),
    eyeAt:['eye_l','eye_r'].map(name=>{const j=3*body.jointNames.indexOf(name);return [0,1,2].map(c=>m.restJoints[j+c])})}
}
// Fitted eyes came out narrower than those in the photo while the marks were held to the
// corners themselves, and shut eyes stayed open while the marks kept their distance.
test('the marks of an open eye end inside its corners and those of a shut eye meet',{skip:unfitted},()=>{
  const {likeness,lids}=head,ids=Array.from(unpackArchive(readFileSync(fitting)).vertices),points=likeness.points(ids,beside),plain=likeness.points(ids),{base,eyeAt}=rested()
  const place=(at,blink)=>at.place(base,eyeAt,{shape:[],eyes:{}},likeness.channels.map(name=>name.startsWith('eyeBlink')?blink:0)).map(v=>1000*v)
  const [open,bare,shut]=[place(points,0),place(plain,0),place(points,1)]
  for(const rows of lids){
    const lid=new Set(rows.flat()),marks=plain.local.flatMap((i,k)=>lid.has(i)?[k]:[]),width=p=>Math.max(...marks.map(k=>p[3*k]))-Math.min(...marks.map(k=>p[3*k]))
    const inside=width(open)/width(bare)
    assert.ok(inside>.7&&inside<.9,'the marks span '+inside.toFixed(2)+' of the eye')
    for(const [k,other] of beside.lean.filter(([k])=>marks.includes(k))){
      const gap=p=>Math.abs(p[3*k+1]-p[3*other+1])
      assert.ok(gap(shut)<1,'the marks of shut lids lie '+gap(shut).toFixed(1)+' mm apart')
      assert.ok(gap(open)>.6*gap(bare),'the marks of an open eye lie '+gap(open).toFixed(1)+' mm apart')
    }
  }
})

// Landmarks alone leave the sex of some faces open, and a man with stubble became a woman.
test('of a woman and a man who fit a photo alike the solver takes the likelier one',{skip},async()=>{
  const {likeness}=head,ids=[]
  for(let i=0;i<head.vertexCount;i+=97)if(head.chart[3*i+2]>.03&&head.chart[3*i+1]>1.48)ids.push(body.mesh.kept[head.offset+i])
  const {base,eyeAt}=rested(),points=likeness.points(ids),view={base,eyeAt,turn:c=>[0,1,2].map(d=>+(c===d)),frame:p=>p.map((v,k)=>v-[0,1.6,0][k%3])}
  const world=view.frame(points.place(base,eyeAt,{shape:[],eyes:{}},likeness.channels.map(()=>0))),camera=[4,-3,1,Math.log(.7),Math.log(.4),0,0]
  const uv=new Float64Array(2*ids.length),sigma=ids.map(()=>.002),weight=ids.map(()=>1)
  ids.forEach((_,k)=>project(camera,world,uv,2*k,3*k))
  const sided=readPeople({ways,groups:Float32Array.from({length:8*shapeCount},(_,i)=>i%shapeCount<6?i<4*shapeCount?.8:-.8:0)})
  const womanly=async unlikely=>{
    const {place}=await solvePerson({points,people:sided,view,photos:[{uv,sigma,weight,start:startCamera(world,uv,sigma,weight)}],
      options:{channels:likeness.channels,unlikely,stages:[{rounds:3,evidence:.1}]}})
    return place.slice(0,6).reduce((s,v)=>s+v,0)
  }
  assert.ok(await womanly([6,0])<0&&await womanly([0,6])>0)
})
// The solver did not know that a look moves the iris. It spread the eyeballs instead, and
// turned the eyes of fitted faces inwards.
test('the solver expects a look to move the marks on the iris as far as it does',{skip},()=>{
  const {likeness}=head,{base,eyeAt}=rested(),iris=[31889,31925,32310,32274],points=likeness.points(iris),rest=likeness.channels.map(()=>0)
  const at=values=>points.place(base,eyeAt,{shape:[],eyes:{}},values),still=at(rest)
  for(const [n,name] of likeness.channels.entries())if(name.startsWith('eyeLook')){
    const moved=at(rest.with(n,.1)),told=points.fields[n],real=moved.map((v,k)=>(v-still[k])/.1)
    assert.ok(Math.hypot(...real)>.005,name+' moves no iris')
    assert.ok(1000*Math.hypot(...real.map((v,k)=>v-told[k]))<1.5,name+' moves the iris by '+[...real].map(v=>(1000*v).toFixed(1))+' instead of '+[...told].map(v=>(1000*v).toFixed(1)))
  }
})

// A known person as a scan, on the resting body.
function scanned({inside=false}={}){
  const {likeness}=head,{triangles}=head.mesh,rest=likeness.channels.map(()=>0)
  const {base,eyeAt}=rested()
  const truth={shape:Float64Array.from({length:shapeCount},(_,k)=>k%3?0:.9*Math.sin(5.1*k)),eyes:{}}
  const {skin,points}=likeness.surface(),place=(person,at=points)=>at.place(base,eyeAt,person,rest)
  const scan=new BufferGeometry(),faces=Array.from(triangles)
  if(inside)for(let k=0;k<faces.length;k+=3)[faces[k],faces[k+1]]=[faces[k+1],faces[k]]
  scan.setAttribute('position',new BufferAttribute(likeness.neutral(base,truth).positions.slice(0,3*head.vertexCount),3));scan.setIndex(faces)
  const wanted=place(truth),far=person=>{const p=place(person);return 1000*Math.sqrt(p.reduce((s,v,k)=>s+(v-wanted[k])**2,0)/skin.length)}
  return {likeness,rest,base,eyeAt,truth,skin,points,place,faces,far,tree:new MeshBVH(scan,{indirect:true}),position:scan.attributes.position}
}
const nobody=()=>({place:new Float64Array(people.count),own:new Float64Array(3*pointCount),shape:new Float64Array(shapeCount),
  eyes:Object.fromEntries(eyeNames.map(n=>[n,0])),points:new Float64Array(3*pointCount)})
test('a face settles on the surface of a scan, whichever side of it is drawn as the outside',{skip},async()=>{
  const {likeness,rest,base,skin,points,place,faces,far,tree,position}=scanned({inside:true}),face=new Triangle()
  const closest=p=>{
    const hit=tree.closestPointToPoint(p,{},0,.02)
    if(!hit)return
    face.setFromAttributeAndIndices(position,...faces.slice(3*hit.faceIndex,3*hit.faceIndex+3))
    return {point:hit.point.clone(),normal:face.getNormal(new Vector3()),distance:hit.distance}
  }
  const surfaceOf=person=>{
    const all=normals(likeness.neutral(base,person).positions,head.mesh.triangles)
    return {positions:place(person),normals:Float64Array.from({length:3*skin.length},(_,k)=>all[3*skin[Math.floor(k/3)]+k%3])}
  }
  const found=await settle({points,people,start:nobody(),values:rest,channels:likeness.channels,surfaceOf,closest,options:{rounds:8,own:0}})
  assert.ok(far(found)<.55*far(nobody()),'the face is '+far(found).toFixed(2)+' mm from the scanned person, the average face '+far(nobody()).toFixed(2))
})
// The marks were followed through the camera at their place in the list, which is that of another
// picture once a picture without a face is left out.
test('the marks of a scan are followed through the picture they were found in, whatever the project wears',{skip},async()=>{
  const {likeness,rest,truth,points,place,far,tree}=scanned(),there=place(truth),count=points.count
  const uv=Float64Array.from({length:2*count},(_,k)=>k%2?0:k/2),ones=Array(count).fill(1)
  const state=newProject('neutral','gnm');state.head.rawExpression={jawOpen:.8}
  const ctx={body,fitIdentity:(_,s)=>body.evaluate({},'relaxed',{head:s.head})},front={},trace=(picture,k)=>picture===front?new Vector3().fromArray(there,3*k):null
  const {state:fitted}=await settleOn(ctx,{trees:[tree],trace},{fit:{...nobody(),photos:[{values:rest}]},points,people,seen:[{photo:{image:front},uv,sigma:ones,weight:ones}],state},()=>{},{rounds:6,own:0})
  const person=decodePerson(fitted.head.preset)
  assert.ok(far(person)<.65*far(nobody()),'the face is '+far(person).toFixed(2)+' mm from the scanned person, the average face '+far(nobody()).toFixed(2))
  assert.deepEqual(fitted.head.rawExpression,{jawOpen:.8})
})
test('the eyes taken from a photo replace what was done to them before',{skip},()=>{
  const id=encodePerson({shape:Float64Array.from({length:shapeCount},(_,k)=>1.5*Math.sin(k)),eyes:{}}),lids=head.lids.flat(2)
  const eyes=change=>{
    const s=newProject('neutral','gnm')
    change(s.head);wearPerson(s,'eyes',id)
    const skin=head.skin(body.evaluate({},'relaxed',{head:s.head}).positions)
    return {s,at:lids.map(i=>[0,1,2].map(c=>1000*skin[3*i+c]))}
  }
  const plain=eyes(()=>{})
  for(const [name,change] of [['a scaled eye',h=>{h.regionEdits={eye_L:[1.2,0,0,0,0,0,0,1]}}],['a blend mode',h=>{h.blendMode='placement'}],['a lid slider',h=>{h.anatomy={left:{lidUpper:100},right:{lidUpper:100}}}],['the last photo',h=>{wearPerson({head:h},'eyes','gnm:face:imani')}]]){
    const {s,at}=eyes(change),off=Math.max(...at.map((p,k)=>Math.hypot(...p.map((v,c)=>v-plain.at[k][c]))))
    assert.ok(off<.3,name+' still moves the lids by '+off.toFixed(2)+' mm')
    if(name==='the last photo')assert.ok(!s.head.appliedBlends?.length,'every photo adds a step to the history')
  }
})

test('a face fitted to a photo comes back from a saved project as the same face',{skip},()=>{
  const id=encodePerson({shape:Float64Array.from({length:shapeCount},(_,k)=>2.5*Math.sin(k)),eyes:{width:-1.2,tilt:.4},points:Float64Array.from({length:450},(_,k)=>1.1*Math.cos(k))})
  const s=newProject('neutral','gnm')
  s.head.preset=id
  const opened=normalizeProject(JSON.parse(JSON.stringify(s)))
  assert.equal(opened.head.preset,id)
  assert.ok(head.hasIdentity(opened.head.preset))
  const skin=preset=>head.skin(body.evaluate({},'relaxed',{head:{...faceSettings(),preset}}).positions).slice()
  const fitted=skin(id),plain=skin('neutral'),far=fitted.reduce((most,v,k)=>Math.max(most,Math.abs(v-plain[k])),0)
  assert.ok(far>.004,'the fitted face moves the skin by '+(1000*far).toFixed(1)+' mm only')
  assert.equal(decodePerson(id.slice(0,-3)),null)
  const {eyes}=decodePerson(encodePerson({shape:[],eyes:{height:8,width:-8}}))
  assert.ok(eyes.height<3&&eyes.width>-3,'an id from a file can throw the lids off the face')
})
// Drawn from the published face components alone, every starter face had the same skull
// and jaw, and all of them read as one family.
test('the starter faces differ in skull and jaw, not only in the face',{skip},()=>{
  const {chart,vertexCount}=head,at=i=>[0,1,2].map(c=>1000*chart[3*i+c]-(c===1?1600:0)),some=inside=>Array.from({length:vertexCount},(_,i)=>i).filter(i=>i%7===0&&inside(...at(i)))
  const face=some((x,y,z)=>z>90&&y>-90&&y<40),skins=Object.keys(head.nativePresets).map(preset=>head.skin(body.evaluate({},'relaxed',{head:faceSettings(preset)}).positions).slice())
  const placed=skins.map(p=>[0,1,2].map(c=>face.reduce((s,i)=>s+p[3*i+c],0)/face.length))
  for(const [name,ids] of [['skulls',some((x,y)=>y>70)],['jaws',some((x,y,z)=>y<-60&&z>20&&Math.abs(x)>25)]]){
    const gaps=skins.flatMap((a,n)=>skins.slice(n+1).map((b,k)=>1000*Math.sqrt(ids.reduce((s,i)=>s+[0,1,2].reduce((t,c)=>t+(a[3*i+c]-placed[n][c]-b[3*i+c]+placed[n+1+k][c])**2,0),0)/ids.length)))
    const usual=gaps.reduce((s,v)=>s+v,0)/gaps.length
    assert.ok(usual>5,'two '+name+' are '+usual.toFixed(1)+' mm apart')
  }
})
