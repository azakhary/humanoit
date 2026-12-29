import * as T from 'three'
import {createAnimeEyes} from '../portrait/anime-eyes.js'
import {createAnimeRig} from '../portrait/anime.js'
import {bodyTriangles,expandAttribute} from './bake.js'

const {smoothstep,lerp}=T.MathUtils

// At the armhole the nearest skin can be the inside of the arm. Keep the
// shoulder and chest side of the joint, including mixed underarm vertices.
export function sleevelessSurface(body,bones){
  const arms=new Set()
  for(const side of ['l','r']){
    const root=bones.find(b=>b.name==='upperarm_'+side)
    if(!root)throw Error('Missing upper arm joint for the sleeveless dress.')
    root.traverse(b=>arms.add(b))
  }
  const {position,skinIndex,skinWeight}=body.attributes
  const keep=new Uint8Array(position.count)
  for(let i=0;i<position.count;i++){
    let arm=0
    for(let k=4*i;k<4*i+4;k++){
      if(arms.has(bones[skinIndex.array[k]]))arm+=skinWeight.array[k]
    }
    // Preserve the original weights on the torso side. Removing even its
    // partial arm contribution would let the shoulder pass through the bodice.
    keep[i]=arm<.5
  }
  const src=body.index.array,indices=[]
  for(let i=0;i<src.length;i+=3){
    const a=src[i],b=src[i+1],c=src[i+2]
    if(keep[a]&&keep[b]&&keep[c])indices.push(a,b,c)
  }
  if(!indices.length)throw Error('Missing body support for the sleeveless dress.')
  return new T.BufferGeometry().setIndex(indices).setAttribute('position',position)
    .setAttribute('skinIndex',skinIndex).setAttribute('skinWeight',skinWeight)
}

// Sample the actual portrait shaders once, without changing the live meshes or camera.
// The iris needs a continuous image. For skin and line work each vertex gets one pixel.
function paint({renderer,camera},source,iris){
  const src=source.material,g=source.geometry.clone(),count=g.attributes.position.count
  const size=iris?512:Math.ceil(Math.sqrt(count))
  const target=new T.WebGLRenderTarget(size,size,{depthBuffer:false})
  if(iris)target.texture.colorSpace=T.SRGBColorSpace
  const project=iris?'gl_Position=vec4(uv.x,2.*opening-1.,0.,1.);':`
    float i=float(gl_VertexID),side=${size}.;
    vec2 pixel=vec2(mod(i,side),floor(i/side));
    gl_Position=vec4((pixel+.5)*2./side-1.,0.,1.);
    gl_PointSize=1.;`
  const mat=new T.ShaderMaterial({
    uniforms:{...src.uniforms},defines:{...src.defines},vertexColors:src.vertexColors,
    side:T.DoubleSide,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
    vertexShader:`#define main portraitMain
      ${src.vertexShader}
      #undef main
      void main(){portraitMain();${project}}`,
    fragmentShader:src.fragmentShader
  })
  // Replace the screen-space silhouette with an inverted hull. Lip width in
  // pixels has no meaning once the marks are attached to the exported mesh.
  if(mat.uniforms.headOutlineValid)mat.uniforms.headOutlineValid={value:false}
  delete mat.defines.LIP_STROKE
  if(!iris)g.setIndex(null)
  const sample=iris?new T.Mesh(g,mat):new T.Points(g,mat)
  sample.matrixAutoUpdate=false
  sample.matrix.copy(source.matrixWorld)
  sample.frustumCulled=false
  const scene=new T.Scene().add(sample)
  const pixels=new Uint8Array(size*size*4)
  const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
  const alpha=renderer.getClearAlpha()
  try{
    renderer.setRenderTarget(target)
    renderer.setClearAlpha(0)
    renderer.clear()
    renderer.render(scene,camera)
    renderer.readRenderTargetPixels(target,0,0,size,size,pixels)
    if(!src.transparent&&!pixels.some((v,i)=>i%4===3&&v))throw Error('Could not bake '+source.name+'.')
    if(!iris)return new T.BufferAttribute(pixels.subarray(0,4*count),4,true)
    const map=new T.DataTexture(pixels,size,size)
    map.colorSpace=T.SRGBColorSpace
    map.magFilter=T.LinearFilter
    map.minFilter=T.LinearMipmapLinearFilter
    map.generateMipmaps=true
    map.needsUpdate=true
    return map
  }finally{
    renderer.setClearAlpha(alpha)
    renderer.setRenderTarget(previous,face,level)
    target.dispose();mat.dispose();g.dispose()
  }
}

// Discard the source portrait, including unreferenced vertices. The UV seams
// duplicate body vertices, so resolve the collar against welded IDs first.
export function trimBody(g,weld,rig){
  const keep=bodyTriangles(g.index.array,weld,rig.removed),remap=new Map(),collar=new Map()
  for(let i=0;i<keep.length;i++){
    const id=keep[i]
    if(!remap.has(id))remap.set(id,remap.size)
    keep[i]=remap.get(id)
  }
  const used=Array.from(remap.keys())
  used.forEach((vertex,i)=>collar.set(weld[vertex],i))
  for(const [key,attr] of Object.entries(g.attributes))g.setAttribute(key,expandAttribute(attr,used))
  g.setIndex(keep)
  g.boundingBox=g.boundingSphere=null
  return Array.from(rig.collar,id=>{
    if(!collar.has(id))throw Error('Missing body vertex at the Anime neck seam.')
    return collar.get(id)
  })
}

// At both boundaries use the exact skinning of the mesh on the other side.
// Inside the bridge fade from the nearest collar weights to neck_02 and head.
export function bindNeck(g,amount,body,collar,bones,map){
  const neck=bones.findIndex(b=>b.name==='neck_02'),head=bones.findIndex(b=>b.name==='head')
  if(neck<0||head<0)throw Error('Missing Anime neck or head joint.')
  const {position,color}=g.attributes,src=body.attributes
  const {data,width,height}=map.image,rgb=new T.Color()
  const ids=new Uint16Array(4*position.count),weights=new Float32Array(ids.length)
  const p=new T.Vector3(),q=new T.Vector3()
  for(let i=0;i<position.count;i++){
    const t=amount.getX(i),a=smoothstep(t,.025,.51),bend=smoothstep(t,.16,.95)
    const influences=new Map()
    function add(id,w){if(w>0)influences.set(id,(influences.get(id)||0)+w)}
    if(a<1){
      let id=collar[i]
      if(i>=collar.length){
        let nearest=Infinity
        p.fromBufferAttribute(position,i)
        for(const vertex of collar){
          const d=q.fromBufferAttribute(src.position,vertex).distanceToSquared(p)
          if(d<nearest){nearest=d;id=vertex}
        }
      }else position.copyAt(i,src.position,id)
      for(let k=0;k<4;k++)add(src.skinIndex.array[4*id+k],(1-a)*src.skinWeight.array[4*id+k])
      if(t<.16){
        // The body atlas is sRGB. Vertex colors on the neck are linear.
        const x=T.MathUtils.clamp(Math.floor(src.uv.getX(id)*width),0,width-1)
        const y=T.MathUtils.clamp(Math.floor(src.uv.getY(id)*height),0,height-1)
        const j=4*(x+y*width),f=smoothstep(t,0,.16)
        rgb.setRGB(data[j]/255,data[j+1]/255,data[j+2]/255,T.SRGBColorSpace)
        color.setXYZ(i,lerp(rgb.r,color.getX(i),f),lerp(rgb.g,color.getY(i),f),lerp(rgb.b,color.getZ(i),f))
      }
    }
    add(neck,a*(1-bend));add(head,a*bend)
    const best=Array.from(influences).sort((a,b)=>b[1]-a[1]).slice(0,4)
    best.forEach(([joint,w],k)=>{ids[4*i+k]=joint;weights[4*i+k]=w})
  }
  g.setAttribute('skinIndex',new T.BufferAttribute(ids,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
}

// Evaluate targets on a private eye rig so a failed export cannot change the live expression.
export function eyeTargets({group,depth,channels,style}){
  const eyes=createAnimeEyes(depth),targets=new Map()
  try{
    for(const [name,pose] of [
      ['eyeBlinkLeft',{blinkLeft:.998}],['eyeBlinkRight',{blinkRight:.998}],
      ['browRaise',{browLeft:1,browRight:1}]
    ]){
      eyes.update({...channels,...pose},style)
      for(const mesh of group.children){
        if(!mesh.visible)continue
        const base=mesh.geometry.attributes.position.array
        const moved=eyes.group.getObjectByName(mesh.name).geometry.attributes.position
        const delta=new T.BufferAttribute(Float32Array.from(moved.array,(v,i)=>v-base[i]),3)
        delta.name=name
        if(!targets.has(mesh))targets.set(mesh,[])
        targets.get(mesh).push(delta)
      }
    }
    return targets
  }finally{eyes.dispose()}
}

// The neutral lip ribbon extends past the corners for the viewport's
// profile shader. Project only the visible width onto the exported face.
function lipPositions(mesh,depth){
  const p=mesh.geometry.attributes.position.clone()
  const scale=mesh.material.uniforms.halfWidth.value/Math.abs(p.getX(0))
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i)
    p.setXYZ(i,x*scale,y,p.getZ(i)+depth(x*scale,y)-depth(x,y))
  }
  return p
}

// Cel speech moves only the painted mouth. Keep the ribbon on the skin
// of the exported pose, even if the editor sampled a lowered jaw.
function openMouth(base,pose,open,depth){
  const amount=1-T.MathUtils.clamp(pose.channels.jawOpen??0,0,1)
  if(!amount)return base
  const round=amount*(1-(pose.channels.smile??0))*(1-(pose.channels.pucker??0))
  const width=Math.abs(open.getX(0))
  for(let i=0;i<open.count;i++){
    const u=open.getX(i)/width,edge=1-Math.sqrt(Math.max(0,1-u*u))
    const clearance=open.getZ(i)-depth(open.getX(i),open.getY(i))
    const x=open.getX(i)*(1-round*(.20+.115*u*u))
    const y=lerp(open.getY(i),.152,.24*amount)+round*(.003-.012*u*u-.012*edge)
    open.setXYZ(i,x,y,pose.depth(x,y)+clearance)
  }
  return open
}

// Use the editor's own shapes and vertex order. Each delta starts at the
// expression that was actually exported, including a partially open jaw.
export function expressionTargets(rig){
  const pose=rig.eyePose(),targets=eyeTargets(pose)
  const mouth=rig.group.getObjectByName('Anime articulation').children[0]
  const base=lipPositions(mouth,pose.depth)
  const sample=createAnimeRig()
  const lips=sample.group.getObjectByName('Anime articulation').children[0]
  const closed=lips.geometry.attributes.color.clone()
  const interior=[]
  try{
    for(const channel of ['smile','pucker','jawOpen']){
      sample.update({...pose.channels,[channel]:1},null,pose.style)
      const eyes=sample.eyePose()
      const pairs=[[rig.head,sample.head],[mouth,lips]]
      if(channel==='smile')for(const eye of pose.group.children){
        if(eye.visible)pairs.push([eye,eyes.group.getObjectByName(eye.name)])
      }
      for(const [src,dst] of pairs){
        const p=src===mouth?base:src.geometry.attributes.position
        let q=src===mouth?lipPositions(dst,eyes.depth):dst.geometry.attributes.position
        // Keep the existing target order on the face and its inverted hull.
        if(channel==='jawOpen')q=src===mouth?openMouth(p,pose,q,eyes.depth):p
        const delta=new T.Float32BufferAttribute(p.count*3,3)
        delta.name=channel
        for(let i=0;i<p.count;i++){
          // Pin the skull socket to the neck for all expressions.
          const f=src===rig.head?smoothstep(p.getZ(i),.21,.294):1
          delta.setXYZ(i,(q.getX(i)-p.getX(i))*f,(q.getY(i)-p.getY(i))*f,(q.getZ(i)-p.getZ(i))*f)
        }
        if(!targets.has(src))targets.set(src,[])
        targets.get(src).push(delta)
      }
    }
    // The enamel, tongue and cavity are zero-area strips at rest. glTF
    // position targets can reveal them, but can't animate the vertex alpha.
    const open=lips.geometry.attributes.color
    for(let i=0;i<open.count;i++)if(!closed.getW(i)&&open.getW(i)===1)interior.push(i)
    return {targets,mouth,base,interior}
  }finally{sample.dispose()}
}

function reverse(g){
  const t=g.index.array
  for(let i=0;i<t.length;i+=3)[t[i],t[i+1]]=[t[i+1],t[i]]
}

function outline(g,width,stroke){
  const shell=new T.BufferGeometry()
  const p=g.attributes.position.clone(),n=g.attributes.normal,v=new T.Vector3()
  for(let i=0;i<p.count;i++){
    const taper=stroke?1-.68*smoothstep(stroke.getY(i),.78,1):1
    v.fromBufferAttribute(n,i).multiplyScalar(width*taper)
    p.setXYZ(i,p.getX(i)+v.x,p.getY(i)+v.y,p.getZ(i)+v.z)
  }
  shell.setAttribute('position',p)
  shell.setIndex(g.index.clone())
  shell.morphTargetsRelative=g.morphTargetsRelative
  if(g.morphAttributes.position)shell.morphAttributes.position=g.morphAttributes.position
  reverse(shell)
  return shell
}

function fittedGeometry(geometry,matrix,geometries){
  const g=new T.BufferGeometry(),attr=geometry.attributes
  geometries.push(g)
  g.setAttribute('position',attr.position.clone())
  g.setIndex(geometry.index.clone())
  if(attr.normal)g.setAttribute('normal',attr.normal.clone())
  g.applyMatrix4(matrix)
  if(matrix.determinant()<0)reverse(g)
  return g
}

// This substitution belongs to the viewport. Keep it synchronous so no other
// frame can see the temporary locks while the GLB writer encodes the images.
export function addAnimeHair(stage,local,geometries,attach){
  const {studio}=stage.figure
  if(!studio?.root.visible)return
  const restore=studio.prepareAnime(stage.look)
  if(!restore)throw Error('Finish loading the hairstyle and leave the Hair Studio inspection view before exporting Anime GLB.')
  try{
    const source=studio.root.getObjectByName('Illustrated locks')
    if(!source?.geometry.attributes.position.count)throw Error('Missing illustrated hair geometry.')
    const matrix=local.clone().multiply(source.matrixWorld)
    const g=fittedGeometry(source.geometry,matrix,geometries)
    const {stroke,guide}=source.geometry.attributes
    const origin=source.material.uniforms.skinOrigin.value
    const linear=new T.Matrix3().setFromMatrix4(matrix)
    // Move each ring as a unit. Let loose sections bend from the temples
    // down, keeping the roots and crown fixed. Vary the bend per lock.
    g.morphTargetsRelative=true
    g.morphAttributes.position=['hairSwayX','hairSwayZ'].map((name,axis)=>{
      const delta=new T.Float32BufferAttribute(stroke.count*3,3)
      delta.name=name
      for(let i=0;i<stroke.count;i++){
        const drop=T.MathUtils.clamp(origin.y+.035-guide.getY(i),0,.30)
        const bend=smoothstep(stroke.getY(i),.16,.86)*drop*(.92+.16*stroke.getZ(i))
        delta.setXYZ(i,axis?0:.22*bend,0,axis?.13*bend:0)
      }
      return delta.applyMatrix3(linear)
    })
    g.setAttribute('color',paint(stage,source,false))
    attach(g,'Anime hair',{vertexColors:true})
    const ink=source.children[0]
    if(ink.visible){
      // A fixed hull needs less expansion than the depth-biased viewport contour.
      const shell=outline(g,.0006*source.material.uniforms.animeInk.value,source.geometry.attributes.stroke)
      geometries.push(shell)
      shell.setAttribute('color',paint(stage,ink,false))
      attach(shell,'Anime hair outline',{vertexColors:true})
    }
  }finally{restore()}
}

export function addAnimePortrait(stage,{g:body,map,head,skeleton,local,bind,geometries,baked}){
  const {figure,model}=stage,rig=figure.animeRig
  const weld=model.refinement?model.refinement.uvLayout().weld:figure.body.baseIndex
  body.deleteAttribute('uv1')
  const collar=trimBody(body,weld,rig),skin=rig.head.material
  const {targets,mouth,base,interior}=expressionTargets(rig)
  function attach(g,name,options){
    const mat=new T.MeshBasicMaterial({name,...options})
    baked.push(mat)
    const mesh=bind(g,mat,name)
    if(!mesh.isSkinnedMesh)head.attach(mesh)
  }
  rig.group.traverseVisible(source=>{
    if(!source.isMesh)return
    const matrix=local.clone().multiply(source.matrixWorld)
    const {geometry,material}=source,attr=geometry.attributes
    const g=fittedGeometry(geometry,matrix,geometries)
    if(source===mouth)g.setAttribute('position',base.applyMatrix4(matrix))
    const shapes=targets.get(source)
    if(shapes){
      const linear=new T.Matrix3().setFromMatrix4(matrix)
      g.morphTargetsRelative=true
      g.morphAttributes.position=shapes.map(delta=>delta.applyMatrix3(linear))
    }
    const name='Anime '+source.name.replace(/^Anime /,'')
    if(attr.opening){
      const uv=attr.uv.clone()
      for(let i=0;i<uv.count;i++)uv.setXY(i,(uv.getX(i)+1)*.5,attr.opening.getX(i))
      g.setAttribute('uv',uv)
      const map=paint(stage,source,true)
      baked.push(map)
      attach(g,name,{map,side:T.DoubleSide})
    }else if(material.isMeshBasicMaterial){
      attach(g,name,{color:material.color,side:T.DoubleSide})
    }else{
      const color=source===mouth?attr.color.clone():paint(stage,source,false)
      if(source===mouth)for(const i of interior)color.setW(i,1)
      g.setAttribute('color',color)
      const neck=source.name==='Anime neck'
      if(neck)bindNeck(g,attr.neck,body,collar,skeleton.bones,map)
      attach(g,name,{vertexColors:true,transparent:material.transparent,side:material.transparent?T.DoubleSide:T.FrontSide})
      if(material===skin&&!neck&&skin.uniforms.animeInk.value>0){
        const width=(source===rig.head?.0075:.0033)*rig.group.scale.x*2*skin.uniforms.animeInk.value
        const shell=outline(g,width)
        geometries.push(shell)
        attach(shell,name+' outline',{color:new T.Color(.13,.047,.039)})
      }
    }
  })
  addAnimeHair(stage,local,geometries,attach)
}
