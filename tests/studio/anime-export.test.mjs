import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {illustratedMesh} from '../../src/hair-studio/anime-lighting.js'
import {createAnimeRig} from '../../src/portrait/anime.js'
import {bakeOutfit} from '../../src/studio/bake.js'
import {addAnimeHair,addAnimePortrait,bindNeck,expressionTargets,eyeTargets,sleevelessSurface,trimBody} from '../../src/studio/anime-export.js'

test('sleeveless support excludes both arms but retains the shoulder side of mixed triangles',()=>{
  const bones=['spine','clavicle_l','upperarm_l','upperarm_r','twist_l','twist_r'].map(name=>Object.assign(new T.Bone(),{name}))
  bones[1].add(bones[2]);bones[2].add(bones[4]);bones[3].add(bones[5])
  const body=new T.BufferGeometry()
  body.setIndex([0,1,2,1,2,3,0,1,4])
  body.setAttribute('position',new T.Float32BufferAttribute(15,3))
  body.setAttribute('skinIndex',new T.Uint16BufferAttribute([0,0,0,0,1,4,0,0,0,5,0,0,4,0,0,0,3,0,0,0],4))
  body.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0,.6,.4,0,0,.75,.25,0,0,.9,.1,0,0,1,0,0,0],4))
  const surface=sleevelessSurface(body,bones)
  assert.deepEqual([...surface.index.array],[0,1,2])
  assert.equal(surface.attributes.skinWeight,body.attributes.skinWeight)
  assert.equal(surface.attributes.skinWeight.getY(2),.25)
  assert.equal(surface.attributes.skinIndex.getX(1),1)
  assert.equal(body.index.count,9)
  assert.throws(()=>sleevelessSurface(body,bones.slice(0,3)),/upper arm/)
  surface.dispose();body.dispose()
})

test('the portrait cut removes unused face vertices and keeps both copies of a UV seam',()=>{
  const g=new T.BufferGeometry()
  g.setIndex([1,2,3,0,1,2,4,2,5])
  g.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,2,0,0,3,0,0,1,0,0,4,0,0],3))
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0,0,0,0,1,1,1,1,0,1,1],2))
  const weld=[0,1,2,3,1,4],rig={removed:[0,0,0,1,0],collar:[2,1]}
  const collar=trimBody(g,weld,rig)
  assert.deepEqual([...g.index.array],[0,1,2,3,2,4])
  assert.equal(g.attributes.position.count,5)
  assert.deepEqual(collar.map(i=>g.attributes.position.getX(i)),[2,1])
  assert.deepEqual([1,3].map(i=>g.attributes.uv.getX(i)),[0,1])
})

test('the Anime body bakes one unlit fabric atlas without the native portrait',()=>{
  const geometry=new T.BufferGeometry()
  geometry.setIndex([0,1,2,1,2,3])
  const body={engine:'epic',baseIndex:[1,2,3,0]}
  const layer={value:new T.Color('#00b4cc')}
  const uniforms={baseTint:layer,baseLayer:{value:true},knitOpacity:{value:.7},animeHighlight:{value:.6}}
  const surface={attributes:{},uniforms,attrs:'',assign:''}
  const figure={body,surface,animeRig:{removed:[1,0,0,0]}}
  const look={renderStyle:'anime',shade:'studio'}
  let passes=0
  const renderer={
    capabilities:{maxTextureSize:8192},getRenderTarget(){},setRenderTarget(){},
    getClearAlpha(){},getClearColor(){},setClearColor(){},
    render(mesh){
      passes++
      assert.deepEqual([...mesh.geometry.index.array],[0,1,2])
      assert.equal(mesh.material.defines.ANIME_BODY,1)
      assert.equal(mesh.material.uniforms.baseTint,layer)
      assert.equal(mesh.material.uniforms.baseLayer.value,true)
      assert.equal(mesh.material.uniforms.knitOpacity.value,.7)
      assert.equal(mesh.material.uniforms.animeHighlight.value,0)
      assert.equal(mesh.material.uniforms.bakeOutput.value,0)
    },
    readRenderTargetPixels(target,x,y,w,h,pixels){pixels.fill(255)}
  }
  const mat=bakeOutfit({look,figure,renderer},geometry,32,{animeBody:true})
  assert.equal(passes,1)
  assert.equal(uniforms.animeHighlight.value,.6)
  assert.equal(mat.isMeshBasicMaterial,true)
  assert.equal(mat.map.colorSpace,T.SRGBColorSpace)
  assert.equal(mat.map.image.width,64)
  assert.deepEqual([...geometry.index.array],[0,1,2,1,2,3])
  mat.map.dispose();mat.dispose();geometry.dispose()
})

test('the bridge follows the original skinning at the collar and the head at the skull',()=>{
  const body=new T.BufferGeometry(),g=new T.BufferGeometry()
  body.setAttribute('position',new T.Float32BufferAttribute([1,2,3],3))
  body.setAttribute('skinIndex',new T.Uint16BufferAttribute([1,2,0,0],4))
  body.setAttribute('skinWeight',new T.Float32BufferAttribute([.75,.25,0,0],4))
  body.setAttribute('uv',new T.Float32BufferAttribute([.75,.25],2))
  const map={image:{width:2,height:1,data:new Uint8Array([0,0,255,255,255,128,0,255])}}
  g.setAttribute('position',new T.Float32BufferAttribute([1,2,3.0001,1,3,3,1,4,3],3))
  g.setAttribute('color',new T.Uint8BufferAttribute(new Uint8Array(12).fill(255),4,true))
  const bones=['root','neck_01','neck_02','head'].map(name=>({name}))
  bindNeck(g,new T.Float32BufferAttribute([0,.3,1],1),body,[0],bones,map)
  const {skinIndex,skinWeight,position,color}=g.attributes
  assert.equal(position.getZ(0),3)
  assert.deepEqual([...color.array.slice(0,4)],[255,55,0,255])
  assert.deepEqual([...skinIndex.array.slice(0,4)],[1,2,0,0])
  assert.deepEqual([...skinWeight.array.slice(0,4)],[.75,.25,0,0])
  assert.deepEqual([...skinIndex.array.slice(-4)],[3,0,0,0])
  assert.deepEqual([...skinWeight.array.slice(-4)],[1,0,0,0])
  assert.equal(new Set(skinIndex.array.slice(4,8)).size,4)
  assert.ok(Math.abs(skinWeight.array.slice(4,8).reduce((a,b)=>a+b)-1)<1e-6)
})

test('eye targets preserve the live pose and isolate the two blinks and brow raise',()=>{
  const rig=createAnimeRig()
  try{
    rig.update({blinkLeft:.2,smile:.4,browRight:.3},null,{browLength:14,browDensity:85})
    const pose=rig.eyePose()
    const before=pose.group.children.map(m=>m.geometry.attributes.position.array.slice())
    const targets=eyeTargets(pose)
    assert.equal(targets.size,pose.group.children.length)
    pose.group.children.forEach((mesh,i)=>{
      const shapes=targets.get(mesh)
      assert.deepEqual(shapes.map(a=>a.name),['eyeBlinkLeft','eyeBlinkRight','browRaise'])
      assert.deepEqual(mesh.geometry.attributes.position.array,before[i])
      const active=mesh.name.endsWith('brow')?2:mesh.name.startsWith('Left')?0:1
      shapes.forEach((a,k)=>assert.equal(a.array.some(x=>Math.abs(x)>1e-6),k===active,mesh.name))
    })
  }finally{rig.dispose()}
})

test('jawOpen preserves the entire exported face, including a partially open starting pose',t=>{
  const rig=createAnimeRig()
  t.after(()=>rig.dispose())
  rig.update({smile:.15,jawOpen:.2})
  const p=rig.head.geometry.attributes.position,before=p.array.slice()
  const {mouth,targets,interior,base}=expressionTargets(rig)
  assert.deepEqual(p.array,before)
  for(const mesh of [mouth,rig.head]){
    const shapes=targets.get(mesh)
    assert.deepEqual(shapes.map(a=>a.name),['smile','pucker','jawOpen'])
    assert.ok(shapes.every(a=>a.array.every(Number.isFinite)))
    assert.ok(shapes.slice(0,2).every(a=>a.array.some(v=>Math.abs(v)>.001)))
  }
  assert.ok(interior.length>0)
  assert.ok(targets.get(rig.head)[2].array.every(v=>v===0))
  const lip=targets.get(mouth)[2],mid=28*18
  assert.ok(base.getY(mid+2)-base.getY(mid+12)>0)
  assert.ok(lip.getY(mid+2)-lip.getY(mid+12)>0)
  rig.update({smile:.15,jawOpen:1})
  const full=expressionTargets(rig)
  for(const mesh of [mouth,rig.head])assert.ok(full.targets.get(mesh)[2].array.every(v=>v===0))
})

test('jawOpen animates only the mouth ribbon and keeps the lips in order',t=>{
  const rig=createAnimeRig()
  t.after(()=>rig.dispose())
  const {mouth,targets,base}=expressionTargets(rig)
  const jaw=targets.get(rig.head)[2],lip=targets.get(mouth)[2]
  assert.ok(jaw.array.every(v=>v===0))
  const depth=rig.eyePose().depth
  for(let i=0;i<base.count;i++){
    const x=base.getX(i)+lip.getX(i),y=base.getY(i)+lip.getY(i)
    const gap=base.getZ(i)+lip.getZ(i)-depth(x,y)
    assert.ok(gap>.002&&gap<.003)
  }
  const mid=28*18
  for(const w of [0,.25,.5,.75,1]){
    const y=i=>base.getY(i)+w*lip.getY(i)
    const gap=y(mid+2)-y(mid+12)
    assert.ok(gap>=.05*w&&gap<=.075*w)
    for(let i=0;i<base.count;i+=18){
      for(let j=2;j<12;j++)assert.ok(y(i+j)>=y(i+j+1)-1e-6)
    }
    for(const corner of [2,2*mid+2]){
      assert.equal(y(corner),y(corner+10))
      if(w===1)assert.ok(Math.abs(y(corner)-(y(mid+2)+y(mid+12))/2)<gap*.18)
    }
  }
})

test('illustrated locks use the fitted frame once and restore the groom even on failure',t=>{
  const src=new T.BufferGeometry()
  src.setIndex([0,1,2])
  src.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3))
  src.setAttribute('stroke',new T.Float32BufferAttribute(12,4))
  src.attributes.stroke.setY(1,1);src.attributes.stroke.setY(2,1)
  src.setAttribute('guide',new T.Float32BufferAttribute([0,1.34,0,0,1.34,0,0,1.69,0],3))
  src.computeVertexNormals()
  const locks=illustratedMesh(src,null),root=new T.Group(),draw=new T.Mesh()
  root.add(draw)
  root.position.set(1,2,3)
  root.updateMatrixWorld()
  const studio={root,prepareAnime(look){
    locks.update(look)
    draw.visible=false
    root.add(locks.mesh)
    locks.mesh.updateMatrixWorld(true)
    return ()=>{locks.mesh.removeFromParent();draw.visible=true}
  }}
  const renderer={
    getRenderTarget(){},setRenderTarget(){},getActiveCubeFace(){},getActiveMipmapLevel(){},
    getClearAlpha(){},setClearAlpha(){},clear(){},render(){},
    readRenderTargetPixels(target,x,y,w,h,pixels){pixels.fill(255)}
  }
  const look={groom:{gloss:20},animeShading:{ink:50}},stage={figure:{studio},look,renderer}
  const geometries=[],names=[],local=new T.Matrix4().makeTranslation(-1,0,0)
  t.after(()=>{
    for(const g of geometries)g.dispose()
    locks.dispose();src.dispose();draw.geometry.dispose();draw.material.dispose()
  })
  const capture=()=>addAnimeHair(stage,local,geometries,(g,name)=>names.push(name))
  capture()
  assert.deepEqual(names,['Anime hair','Anime hair outline'])
  assert.deepEqual([...geometries[0].attributes.position.array.slice(0,3)],[0,2,3])
  assert.deepEqual([...geometries[1].index.array],[1,0,2])
  const sway=geometries[0].morphAttributes.position
  assert.deepEqual(sway.map(a=>a.name),['hairSwayX','hairSwayZ'])
  assert.equal(geometries[1].morphAttributes.position,sway)
  assert.ok(sway[0].getX(1)>.03&&sway[1].getZ(1)>.02)
  assert.equal(sway[0].getZ(1),0)
  assert.equal(sway[1].getX(1),0)
  for(const attr of sway)for(const i of [0,2])assert.equal(new T.Vector3().fromBufferAttribute(attr,i).length(),0)
  src.attributes.stroke.setY(1,.5)
  capture()
  const middle=geometries[2].morphAttributes.position[0].getX(1)
  assert.ok(middle>.02&&middle<sway[0].getX(1))
  assert.equal(geometries[2].morphAttributes.position,geometries[3].morphAttributes.position)
  assert.equal(geometries[0].attributes.color.count,3)
  assert.deepEqual([...src.index.array],[0,1,2])
  assert.equal(draw.visible,true)
  assert.equal(locks.mesh.parent,null)
  look.animeShading.ink=0
  capture()
  assert.deepEqual(names.slice(4),['Anime hair'])
  renderer.render=()=>{throw Error('Hair render cancelled')}
  assert.throws(capture,/Hair render cancelled/)
  assert.equal(draw.visible,true)
  assert.equal(locks.mesh.parent,null)
  studio.prepareAnime=()=>undefined
  assert.throws(capture,/Hair Studio inspection/)
  root.visible=false
  capture()
  assert.equal(names.length,5)
})

test('a failed shader bake restores the render target and preserves the portrait',()=>{
  const rig=createAnimeRig(),g=new T.BufferGeometry()
  g.setIndex([0,1,2])
  g.setAttribute('position',new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1],3))
  g.computeVertexNormals()
  const figure={animeRig:{...rig,removed:[0,0,0],collar:[0,1,2]},body:{baseIndex:[0,1,2]}}
  const live={},targets=[],geometries=[]
  let alpha=.8
  const renderer={
    getClearAlpha:()=>alpha,setClearAlpha:v=>{alpha=v},clear(){assert.equal(alpha,0)},
    getRenderTarget:()=>live,getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>1,
    setRenderTarget:(...args)=>targets.push(args),
    render(){throw Error('Cancelled render')}
  }
  const index=rig.head.geometry.index
  try{
    assert.throws(()=>addAnimePortrait({figure,model:{},renderer},{g,local:new T.Matrix4(),geometries}),/Cancelled render/)
    assert.equal(alpha,.8)
    renderer.render=()=>{}
    renderer.readRenderTargetPixels=()=>{}
    assert.throws(()=>addAnimePortrait({figure,model:{},renderer},{g,local:new T.Matrix4(),geometries}),/Could not bake/)
    assert.equal(alpha,.8)
    assert.deepEqual(targets.at(-1),[live,2,1])
    assert.equal(rig.head.geometry.index,index)
    assert.equal(rig.group.visible,true)
  }finally{
    for(const geometry of geometries)geometry.dispose()
    g.dispose();rig.dispose()
  }
})
