import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import test from 'node:test'
import {build} from 'esbuild'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {groomExportMessage,checkedGrooms,removeGroom,groomExportBlock,hairCovered,animeFaceRig,hairNotice} from '../../src/hair-studio/groom/project.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {cameraTools} from '../../src/studio/view.js'
import {encodeGroom} from '../../src/hair-studio/groom/format.js'
import {encodeSkin} from '../../src/hair-studio/groom/skin.js'
import {HEAD} from '../../src/head/archive.js'
import {importedGrooms} from '../../src/hair-studio/groom/index.js'
import {settings as groomSettings} from '../../src/hair-studio/curves.js'
import {restoreTab} from '../../src/app/reset.js'
import {reviewBounds} from '../../src/automation/review-render.js'
import {apparelBindings} from '../../src/wizard/apparel-binding.js'

// Bundle one source module with named stand-ins for the modules that need a
// browser or private character data.
async function load(entry,mocks){
  const out=await build({entryPoints:[entry],bundle:true,format:'esm',platform:'node',write:false,logLevel:'silent',
    plugins:[{name:'fixtures',setup(b){
      b.onResolve({filter:/.*/},({path,kind})=>{
        if(kind==='entry-point')return
        const key=Object.keys(mocks).find(k=>path.endsWith(k))
        if(key)return {path:key,namespace:'fixture'}
        if(kind==='dynamic-import')return {path,namespace:'unused'}
      })
      b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:mocks[path]}))
      b.onLoad({filter:/.*/,namespace:'unused'},()=>({contents:''}))
    }}]})
  return import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const names=list=>list.split(' ').map(n=>'export const '+n+'=(...a)=>globalThis.stub?.("'+n+'",...a)').join('\n')

const file=(name,digit='a')=>({id:digit.repeat(64),name})
const pair=()=>({groomHair:file('hair.hgr','1'),groomSkin:file('skin.hgsk','2')})
const settings=()=>({hair:{width:150}})
const worn=(attachments=pair(),look={},engine='epic')=>({engine,attachments,look})

test('settings are checked, copied and kept only beside their file',()=>{
  const source=settings(),copy=checkedGrooms(source,pair())
  assert.deepEqual(copy,source)
  assert.notEqual(copy.hair,source.hair)
  for(const empty of [undefined,null,{},settings()])assert.equal(checkedGrooms(empty,{}),undefined)
  for(const bad of [false,[],'x',{brows:{}},{hair:null},{hair:{color:'#112233'}},{hair:{width:9}},{hair:{width:301}},
    {hair:{width:'100'}},{hair:{constructor:1}}])
    assert.throws(()=>checkedGrooms(bad,pair()),/Invalid imported groom settings/,JSON.stringify(bad))
})

test('removing takes both files and the setting, and nothing else',()=>{
  const state={attachments:{...pair(),groom:file('g')},look:{hair:'bun',grooms:settings()}}
  removeGroom(state)
  assert.deepEqual(state,{attachments:{groom:file('g')},look:{hair:'bun'}})
})

const saved=()=>({look:{hair:'bun'},head:{},attachments:{}})
const changed=()=>({look:{hair:'bun',grooms:settings()},head:{},attachments:pair()})

test('Hair reset goes back to the saved strands, and Style reset keeps them',()=>{
  const added=changed()
  restoreTab(added,saved(),'Hair','Hairstyle')
  assert.deepEqual(added,saved())
  const removed=saved()
  restoreTab(removed,changed(),'Hair','Hairstyle')
  assert.deepEqual(removed,changed())
  const styled=changed()
  restoreTab(styled,saved(),'Style')
  assert.deepEqual(styled,changed())
})

const libraryModules={
  'preferences.js':names('preference'),
  'export-terms.js':names('researchHair'),
  'storage.js':names('listHairstyles saveHairstyle removeHairstyle saveAsset listRecentHairstyles removeRecentHairstyle saveRecentHairstyle'),
  'ui.js':names('select attr h div span info button tool titleRow pressed icon'),
  'platform/hairstyles.js':names('validHairstyle hairstyleLimit'),
  'mannequin.js':names('hairThumbnail'),
  'character-library.js':'export const hairPackages=[];'+names('installed readLibraryFile')
}

test('the library does not edit or remove the hairstyle behind imported hair',async t=>{
  const {libraryPanel}=await load('src/hair-studio/library.js',libraryModules)
  const labels=[],node={append(){}}
  globalThis.stub=(name,label)=>{
    if(name==='button')labels.push(label)
    if(name==='listHairstyles'||name==='listRecentHairstyles')return Promise.resolve([])
    return node
  }
  t.after(()=>delete globalThis.stub)
  const offered=attachments=>{
    labels.length=0
    libraryPanel({s:{look:{hair:'studio',groom:groomSettings('lob')},attachments},watch(){}},{})
    return labels.filter(l=>l==='Edit hairstyle'||l==='Remove hair')
  }
  assert.deepEqual(offered(pair()),[])
  assert.deepEqual(offered({}),['Edit hairstyle','Remove hair'])
})

test('a chosen hairstyle removes the imported hair',async()=>{
  const {setHairStyle}=await load('src/hair-studio/library.js',libraryModules)
  const style={groom:groomSettings('lob'),color:'#523120',name:'Lob'}
  const state={look:{grooms:settings()},attachments:pair()}
  setHairStyle(state,style)
  assert.equal(state.look.hair,'studio')
  assert.deepEqual(state.attachments,{})
  assert.equal(Object.hasOwn(state.look,'grooms'),false)
})

test('the panel appears only with imported hair, and edits thickness or removes',async t=>{
  const {groomPanel}=await load('src/hair-studio/groom/panel.js',{'ui.js':names('button div info picker row section slider span')})
  const buttons=[],sliders=[],pickers=[],replaced=[],colors=['#112233']
  globalThis.stub=(name,...a)=>{
    if(name==='picker')pickers.push(a.slice(1))
    if(name==='button')buttons.push({label:a[0],click:a[1]})
    if(name==='slider')sliders.push({read:a[2],write:a[3]})
    return {}
  }
  t.after(()=>delete globalThis.stub)
  const ctx={s:{look:{},attachments:{}},saveId:'p',stage:{figure:{grooms:{view:()=>undefined}}},focus(){},
    edit:fn=>fn(ctx.s),task:(label,fn)=>fn(),snapshot:()=>structuredClone(ctx.s),
    replace:async(next,options)=>{replaced.push(options);ctx.s=next}}
  assert.equal(groomPanel(ctx,colors),null)
  ctx.s={look:{},attachments:pair()}
  groomPanel(ctx,colors)
  assert.deepEqual(pickers,[['hairColor','Color',colors]])
  assert.equal(sliders[0].read(),100)
  sliders[0].write(180,'commit')
  assert.deepEqual(ctx.s.look.grooms,{hair:{width:180}})
  const before=ctx.s
  assert.deepEqual(buttons.map(b=>b.label),['Remove'])
  await buttons[0].click()
  assert.deepEqual([ctx.s.attachments,ctx.s.look],[{},{}])
  assert.deepEqual(replaced,[{fit:false,id:'p'}])
  // The earlier state stays whole, so undo can bring the hair back.
  assert.deepEqual(before.attachments,pair())
})

test('headwear and a visible beanie cover imported hair',()=>{
  const beanie=createGarment('beanie'),hidden={...createGarment('beanie'),visible:false}
  assert.equal(hairCovered({head:'scarf'}),true)
  assert.equal(hairCovered({head:'none'}),false)
  assert.equal(hairCovered({}),false)
  assert.equal(hairCovered({},[beanie]),true)
  assert.equal(hairCovered({},[hidden]),false)
  assert.equal(hairCovered({clothing:false,head:'scarf'},[beanie]),false)
  // A preview look carries the flag and may come without items.
  assert.equal(hairCovered({hairCover:beanie.regions.whole.fit}),true)
  // A beanie with every fit value at zero still covers.
  const flat={...beanie,regions:{whole:{...beanie.regions.whole,fit:{ease:0,height:0,tilt:0}}}}
  assert.equal(hairCovered({},[flat]),true)
})

// The ways a look can have imported hair. blocked: it is shown.
const beanie=createGarment('beanie')
const looks=[
  {name:'visible',blocked:true},
  {name:'the illustrated face',look:{renderStyle:'anime'},blocked:true},
  {name:'switched off',look:{showHair:false}},
  {name:'headwear',look:{head:'scarf'}},
  {name:'a beanie',items:[beanie]},
  {name:'a hidden beanie',items:[{...beanie,visible:false}],blocked:true},
  {name:'clothing off',look:{clothing:false,head:'scarf'},items:[beanie],blocked:true}
]
const dressed=({look,items})=>({...worn(pair(),look),...items&&{wardrobe:{items}}})
const modelKinds=['glb','obj','assembly','animation','game','vrm','voice','usdz',undefined]

test('a model export stops only for imported hair which is shown',()=>{
  for(const one of looks)for(const kind of modelKinds)
    assert.equal(groomExportBlock(dressed(one),kind),one.blocked?groomExportMessage:null,one.name+' '+kind)
  for(const kind of ['csv','maps','faceMaps','faceCurves','bodyState','faceState','templates'])
    assert.equal(groomExportBlock(worn(),kind),null,kind)
  assert.equal(groomExportBlock(worn({}),'glb'),null)
  assert.equal(groomExportBlock(undefined,'glb'),null)
  assert.match(groomExportMessage,/Show hair.*remove/)
})

test('the Hair panel says why hair is not on screen',()=>{
  const rig={renderStyle:'anime',animeFace:true,shade:'studio'}
  assert.equal(animeFaceRig(rig),true)
  for(const change of [{renderStyle:'realistic'},{animeFace:false},{shade:'clay'}])
    assert.equal(animeFaceRig({...rig,...change}),false,JSON.stringify(change))
  const notice=(look,attachments=pair(),items)=>hairNotice({look:{hair:'none',...look},attachments,wardrobe:{items}})
  assert.match(notice(rig),/Anime face rig hides imported hair/)
  assert.equal(notice({...rig,animeFace:false}),'')
  // The rig has its own grown hair.
  assert.equal(notice({...rig,hair:'bun'},{}),'')
  assert.equal(notice(rig,{}),'')
  assert.match(notice({...rig,head:'scarf'}),/Headwear/)
  assert.match(notice({},pair(),[beanie]),/Headwear/)
  assert.match(notice({showHair:false}),/Show hair/)
  assert.match(notice({shade:'wire'}),/Wire/)
  assert.equal(notice({}),'')
})

test('the assistant removes imported hair with the hairstyle',async()=>{
  const {run}=await load('src/automation/groom.js',{
    'project-catalog.js':'export const projectStore=null',
    'preferences.js':names('preference'),
    'character-library.js':'export const hairPackages=[];'+names('installed'),
    'export-terms.js':names('researchHair'),
    'hair-studio/library.js':names('readPackageHair readHairFile setHairStyle'),
    'platform/hairstyles.js':names('validHairstyle'),
    'platform/web/projects.js':names('digest')
  })
  const ctx={
    s:{engine:'epic',look:{hair:'none',hairColor:'#523120',grooms:settings()},attachments:pair()},
    stage:{figure:{studio:{root:{visible:false}},grooms:{view:()=>({mesh:{visible:true}})}}},
    snapshot:()=>structuredClone(ctx.s),
    task:(label,fn)=>fn(),
    replace:async next=>{ctx.s=next;return true}
  }
  const options={signal:new AbortController().signal,guard(){},progress(){}}
  const {current}=await run(ctx,'humanoit_list_hairstyles',{},options)
  assert.deepEqual([current.cut,current.visible,current.color,current.settings],['imported',true,'#523120',null])
  ctx.s.look.grooms={hair:{width:90}}
  const next=(await run(ctx,'humanoit_list_hairstyles',{},options)).current
  assert.notEqual(next.revision,current.revision)
  ctx.s.attachments.groomSkin=file('other','3')
  await assert.rejects(run(ctx,'humanoit_apply_hairstyle',{expected:next.revision,id:'none'},options),/Hair changed/)
  const latest=(await run(ctx,'humanoit_list_hairstyles',{},options)).current
  await run(ctx,'humanoit_apply_hairstyle',{expected:latest.revision,id:'none'},options)
  assert.deepEqual([ctx.s.look.hair,ctx.s.attachments],['none',{}])
  assert.equal(Object.hasOwn(ctx.s.look,'grooms'),false)
})

test('a head close-up takes the long frame for visible imported hair',t=>{
  globalThis.cancelAnimationFrame=()=>{}
  globalThis.matchMedia=()=>({matches:true})
  const camera=new T.PerspectiveCamera(29,.6,.01,80),orbit=new OrbitControls(camera)
  // The move scales from the current distance, which must not be zero.
  camera.position.set(0,0,2)
  const native={visible:false},imported={visible:false}
  const stage={camera,orbit,model:{joints:[0,1.6,0]},padding:()=>.8,render(){},look:{groom:{cut:'cascade'}},
    figure:{body:{engine:'epic',jointNames:['head']},group:{position:new T.Vector3()},
      geometry:{boundingBox:new T.Box3(new T.Vector3(-.4,0,-.2),new T.Vector3(.4,1.8,.2))},
      studio:{root:native},grooms:{view:()=>({mesh:imported})}}}
  const view=cameraTools(stage,{clientWidth:920,clientHeight:800})
  t.after(()=>{
    view.dispose()
    delete globalThis.cancelAnimationFrame
    delete globalThis.matchMedia
  })
  // Frame height in metres and the drop below the head close-up's aim.
  const frame=()=>{
    view.focus('head','front',false)
    return [orbit.getDistance()*2*Math.tan(camera.fov*Math.PI/360),1.6+.052-orbit.target.y]
  }
  const near=(size,drop)=>frame().forEach((v,i)=>assert.ok(Math.abs(v-[size,drop][i])<1e-9,v+' '+[size,drop][i]))
  near(.3/.6,0)
  imported.visible=true
  // A hidden native cascade does not lengthen the frame further.
  near(.37/.6,.053)
  native.visible=true
  near(.43/.6,.123)
})

const strands=()=>encodeGroom({offsets:Uint32Array.of(0,2),positions:Float32Array.of(0,1.7,0,.3,2.4,.1),
  radii:Float32Array.of(.0001,.0001),group:Uint16Array.of(0)})

test('asset restore leaves the figure alone when a strand or skin file is damaged',async t=>{
  const {bindRuntime}=await load('src/app/runtime.js',{
    'body-controls.js':names('bodyControl'),
    'face-recipe.js':names('setFaceIdentity'),
    'studio-presets.js':names('bodyPreset donorsFor'),
    'preview-styles.js':names('applyRecommendedFill copyPreviewStyle'),
    'identity-files.js':names('dnaKind readIdentity fingerprint'),
    'eye-accessories.js':names('prepareEyeSurfaces'),
    'makeup-material.js':names('prepareMakeup'),
    'eye-atlas.js':names('prepareLookEyes'),
    'clothing/atelier.js':names('addGarmentPreset'),
    'petite-fit.js':names('petiteCard'),
    'head/regions.js':names('hasRegions'),
    './models.js':names('calculate getEngine project presetsFor faceSettings'),
    'presets/epic.js':names('loadEpicPresets'),
    'epic/definition.js':names('athleticKey loadAthleticBody'),
    'studio/overrides.js':'export const paintSlots=[]',
    './storage.js':names('normalizeProject getAsset saveAsset labelOf nativeProject'),
    'studio/stage.js':names('comparisonLook keepFrame')
  })
  const skin=encodeSkin(new Float32Array(3*HEAD)),store=new Map([
    ['1'.repeat(64),strands()],['2'.repeat(64),skin],
    ['3'.repeat(64),strands().subarray(1)],['4'.repeat(64),encodeSkin(new Float32Array(6))],
    ['5'.repeat(64),strands()]])
  const reads=[]
  let figureRestores=0
  globalThis.stub=(name,id)=>{
    assert.equal(name,'getAsset')
    reads.push(id[0])
    return Promise.resolve(store.get(id))
  }
  t.after(()=>delete globalThis.stub)
  const grooms=importedGrooms(new T.Group(),{triangles:new Uint32Array()})
  t.after(()=>grooms.dispose())
  const ctx={s:{attachments:pair()},stage:{renderer:{capabilities:{maxTextureSize:8}},
    figure:{grooms,surface:{overrides:{restore:async()=>{figureRestores++}}}}}}
  bindRuntime(ctx)
  const restore=async attachments=>{
    ctx.s={attachments}
    reads.length=0
    await ctx.restoreAssets()
    return reads
  }
  assert.deepEqual(await restore(pair()),['1','2'])
  const shown=grooms.view('hair')
  assert.deepEqual(await restore(pair()),[])
  const kept=figureRestores
  for(const [hair,reference,message] of [['3','2',/groom/],['5','4',/does not match this head/]]){
    await assert.rejects(restore({groomHair:file('h',hair),groomSkin:file('s',reference)}),message)
    assert.equal(grooms.view('hair'),shown)
    assert.deepEqual([grooms.id('hair'),grooms.skinId],['1'.repeat(64),'2'.repeat(64)])
    assert.equal(figureRestores,kept)
  }
  // Undo and redo of a removal.
  await restore({})
  assert.deepEqual([grooms.has('hair'),grooms.skinId],[false,undefined])
  assert.deepEqual(await restore(pair()),['1','2'])
  assert.equal(grooms.has('hair'),true)
})

const exportModules={
  'package-writer.js':names('editableFace isCharacterFile writeCharacterFile writeRecords'),
  'export-source.js':names('characterNotice usesCharacterPackage'),
  'epic/export-terms.js':'export const epicExportNotice=[]',
  'hair-studio/export-terms.js':names('confirmHairExport exportGroom includeHairNotice'),
  './download.js':names('confirmExport'),
  'rig/schema.js':names('isRigged'),
  'bone-names.js':'export const boneNames={}',
  'preferences.js':names('preference'),
  'ui.js':names('download slug'),
  'storage.js':names('assemblyProjectFiles'),
  'photo.js':names('capture'),
  'compatibility.js':names('hasConversion'),
  'measurement-report.js':names('measurementRows'),
  'face-capabilities.js':names('faceCapabilities')
}

test('the editor refuses before any export notice',async t=>{
  const {exportAsset}=await load('src/app/export.js',exportModules)
  const calls=[]
  globalThis.stub=name=>{calls.push(name)}
  t.after(()=>delete globalThis.stub)
  for(const kind of ['glb','obj','assembly','animation','game','vrm'])
    await assert.rejects(exportAsset({s:worn()},kind),{message:groomExportMessage},kind)
  // Only the format check and the bone name preference run first.
  assert.deepEqual(calls.filter(n=>n!=='preference'&&n!=='isCharacterFile'),[])
})

test('the editor goes on to its export with hair which is not shown',async t=>{
  const {exportAsset}=await load('src/app/export.js',exportModules)
  const calls=[]
  globalThis.stub=name=>{calls.push(name)}
  t.after(()=>delete globalThis.stub)
  for(const one of looks.filter(x=>!x.blocked)){
    calls.length=0
    assert.equal(await exportAsset({s:dressed(one)},'glb'),false,one.name)
    assert.ok(calls.includes('confirmHairExport'),one.name)
  }
})

test('the assistant goes on to its export with hair which is not shown',async t=>{
  const {run}=await load('src/automation/files.js',{
    'project-catalog.js':'export const projectStore={id:"root"}',
    'download.js':names('pendingExportTerms'),
    'rig/modes.js':'export const isRigged=()=>false',
    'project-file.js':names('validAsset')
  })
  globalThis.stub=()=>[]
  t.after(()=>delete globalThis.stub)
  for(const one of looks){
    const ctx={s:dressed(one),origin:{},task:async()=>{throw Error('the export task')}}
    await assert.rejects(run(ctx,'humanoit_export',{preset:'rigged'},{signal:new AbortController().signal,progress(){}}),
      {message:one.blocked?groomExportMessage:'the export task'},one.name)
  }
})

test('the voice export stops only for imported hair which is shown',async t=>{
  const element='const element=()=>({append(){},style:{},classList:{add(){}},isConnected:true,addEventListener(){}})\n'
  const {voiceLibrary}=await load('src/app/voice-panel.js',{
    'ui.js':element+'attr,div,download,h,icon,info,pressed,readFile,select,slug,span,titleRow,toggle,tool'.split(',')
      .map(n=>'export const '+n+'=element').join('\n')+
      '\nexport const button=(label,press)=>{const out=element();globalThis.stub("button",label,press);return out}',
    'companion.js':names('ensureCompanion localFetch'),
    'storage.js':names('getAsset saveAsset'),
    'face-capture.js':names('faceCapture'),
    'export-source.js':names('characterNotice'),
    'hair-studio/export-terms.js':names('confirmHairExport exportGroom hairExportConsent includeHairNotice'),
    'voice.css':''
  })
  let press,asked
  globalThis.stub=(name,label,action)=>{
    if(name==='button'&&label==='Export GLB and audio')press=action
    if(name==='confirmHairExport'){asked=true;return Promise.resolve(false)}
  }
  t.after(()=>delete globalThis.stub)
  const slot='voice_'+'b'.repeat(64)
  for(const one of looks){
    const state=dressed(one),errors=[]
    state.attachments[slot]={id:'b'.repeat(64),name:'take.wav',duration:1,peaks:[]}
    const ctx={s:state,stage:{figure:{}},error:e=>errors.push(e.message)}
    voiceLibrary(ctx).panel(area(),{})
    asked=false
    await press()
    assert.deepEqual([errors,asked],one.blocked?[[groomExportMessage],false]:[[],true],one.name)
  }
  function area(){return {append(){},style:{},isConnected:true}}
})

test('the assistant cannot export a model with imported hair',async t=>{
  const {run}=await load('src/automation/files.js',{
    'project-catalog.js':'export const projectStore={id:"root"}',
    'download.js':names('pendingExportTerms'),
    'rig/modes.js':'export const isRigged=()=>false',
    'project-file.js':names('validAsset')
  })
  const calls=[]
  globalThis.stub=name=>{calls.push(name);return []}
  t.after(()=>delete globalThis.stub)
  const ctx={s:worn(),origin:{},task:async()=>assert.fail('no export task')}
  await assert.rejects(run(ctx,'humanoit_export',{preset:'rigged'},{signal:new AbortController().signal,progress(){}}),
    {message:groomExportMessage})
  assert.deepEqual(calls,[])
})

// The hash was taken from the module before imported hair existed.
test('the apparel fingerprint changes only with imported hair',async()=>{
  const stamp=async(attachments,grooms,look={})=>{
    const s={engine:'epic',preset:'neutral',attachments,
      look:{clothing:false,hair:'bun',hairColor:'#523120',...(grooms&&{grooms}),...look},wardrobe:{items:[]}}
    const binding=apparelBindings({s},{previews:{outputs:{'dressed-front':'f','dressed-side':'s'}}})
    return (await binding({id:'clothing'})).stamp
  }
  const plain=await stamp({})
  assert.equal(plain,'3230d867cb0a57b23fc66f7046f251850d05c5521ba4bf153c9bcfcfe1cc3547')
  const hair=await stamp({groomHair:file('h')})
  assert.notEqual(hair,plain)
  assert.notEqual(await stamp({groomHair:file('h','b')}),hair)
  assert.notEqual(await stamp({groomHair:file('h')},{hair:{width:120}}),hair)
  const visible=await stamp(pair(),settings())
  assert.notEqual(await stamp({...pair(),groomSkin:file('other','3')},settings()),visible)
  assert.notEqual(await stamp(pair(),settings(),{showHair:false}),visible)
  assert.notEqual(await stamp(pair(),settings(),{animeFace:true}),visible)
})

test('review framing includes visible imported hair',t=>{
  const group=new T.Group(),portrait=new T.Group()
  group.add(portrait)
  const grooms=importedGrooms(portrait)
  t.after(()=>grooms.dispose())
  grooms.attach('hair','1'.repeat(64),strands())
  const figure={group,portrait:{group:portrait},grooms}
  for(const hair of [true,false]){
    grooms.update({shade:'studio',hairColor:'#523120'},{hair})
    group.updateMatrixWorld()
    for(const node of ['hair','clothing'])assert.equal(reviewBounds(figure,node).max.y>2.39,hair,node)
    assert.ok(reviewBounds(figure,'head').isEmpty())
  }
})

test('a saved project keeps both files, and one without them gains nothing',async()=>{
  const rows=new Map()
  globalThis.indexedDB={open(){
    const request={result:{transaction(){
      const tx={objectStore:()=>({get:key=>({result:rows.get(key)}),put:(value,key)=>{rows.set(key,value);return {}}})}
      queueMicrotask(()=>tx.oncomplete())
      return tx
    }}}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  const {bundle,readProject,normalizeProject,saveAsset}=await load('src/app/storage.js',{
    './models.js':`export const names={},faceSettings=()=>({}),lookFor=()=>({}),presetsFor=()=>[]
      export const project=(preset,engine='epic')=>({preset,engine,name:'Fixture',pose:'a',targets:{},detail:{},
        look:{hair:'bun',hairColor:'#523120'},angles:{},translations:{},head:{},digits:{left:{},right:{}},ranges:{},
        blend:{amount:0},material:{},attachments:{},layers:[]})`,
    'epic/index.js':'export const presets=[],poses={a:"A"}'
  })
  const fixture=()=>({preset:'neutral',engine:'epic',name:'Fixture',look:{hair:'bun'},attachments:{}})
  const plain=normalizeProject(fixture())
  assert.equal(Object.hasOwn(plain.look,'grooms'),false)
  assert.equal(JSON.stringify(plain).includes('groomHair'),false)
  assert.equal(JSON.stringify(plain).includes('groomSkin'),false)
  const orphan=fixture()
  orphan.look.grooms=settings()
  assert.equal(Object.hasOwn(normalizeProject(orphan).look,'grooms'),false)
  for(const [slot,item] of Object.entries(pair()))
    assert.throws(()=>normalizeProject({...fixture(),attachments:{[slot]:item}}),/incomplete/,slot)
  const stale={...fixture(),attachments:pair(),look:{hair:'none',hairCover:{},nativeHair:true}}
  const restored=normalizeProject(stale)
  assert.equal(restored.look.nativeHair,undefined)
  assert.equal(groomExportBlock(restored,'glb'),groomExportMessage)
  assert.throws(()=>normalizeProject({...stale,engine:'momentum'}),/Imported hair needs the MetaHuman body/)
  assert.throws(()=>normalizeProject({...fixture(),look:{grooms:{hair:{gloss:1}}}}),/groom settings/)
  const bytes=strands(),skin=encodeSkin(Float32Array.of(0,1.6,0)),state=fixture()
  state.attachments.groomHair=await saveAsset(bytes,'hair.hgr')
  state.attachments.groomSkin=await saveAsset(skin,'skin.hgsk')
  state.look.grooms={hair:{width:120}}
  const id=createHash('sha256').update(bytes).digest('hex')
  assert.deepEqual(state.attachments.groomHair,{id,name:'hair.hgr'})
  const skinId=state.attachments.groomSkin.id
  const archive=await bundle(normalizeProject(state))
  rows.clear()
  const copy=await readProject(archive)
  assert.deepEqual(copy.attachments,state.attachments)
  assert.deepEqual(copy.look.grooms,state.look.grooms)
  assert.deepEqual(new Uint8Array(rows.get(id)),bytes)
  assert.deepEqual(new Uint8Array(rows.get(skinId)),skin)
})
