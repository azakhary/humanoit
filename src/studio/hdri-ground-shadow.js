// Flat-ground shadow catcher. Rasterize the actual posed triangles onto XZ
// once per sampled light, then add weighted visibility masks. No ray tracing,
// no new material variants on the character, and no writes to the HDR texture.
import * as T from 'three'
import {createHDRISurfaceShadow} from './hdri-surface-shadow.js'

export function projectedGroundPoint(point,direction,ground=0,position=null,minDenominator=.08){
  const [x,y,z]=point,h=Math.max(0,y-ground)
  const [dx,dy,dz]=position?[position[0]-x,position[1]-y,position[2]-z]:direction
  const den=Math.max(minDenominator,dy)
  return [x-dx*h/den,z-dz*h/den]
}

// The clamp bounds the shallow-angle shadow to the same maximum slope as
// a directional source. A constant denominator floor for the entire caster
// also makes the projected bounds conservative: the X/Z extrema of the
// clamped perspective projection occur at bounding-box corners.
export function groundShadowProjectionSample(sample,bounds){
  if(!sample.position)return {...sample,minDenominator:.08,localElevation:sample.direction[1]}
  const [x,y,z]=sample.position
  const dx=Math.max(Math.abs(x-bounds.min.x),Math.abs(x-bounds.max.x))
  const dz=Math.max(Math.abs(z-bounds.min.z),Math.abs(z-bounds.max.z))
  const center=bounds.getCenter(new T.Vector3())
  const delta=new T.Vector3(x,y,z).sub(center)
  const distance=delta.length()
  return {...sample,minDenominator:Math.max(.01,.08*Math.hypot(dx,dz)),
    localElevation:distance>1e-6?delta.y/distance:0}
}

// Hold a world-anchored texel grid while the posed silhouette fits inside
// it. Small pose changes therefore cannot translate or rescale the grid.
// Quantize in eighth-octave steps with 6% headroom and move by whole texels.
// Retain the previous grid only while it is within 25% of the current
// required extent. A long shadow or wide pose must not permanently reduce
// texel density for the rest of the animation. Static draws are tight.
export function stableShadowBounds(min,max,resolution,previous=null){
  const compatible=previous?.resolution===resolution
  const lower=[],span=[]
  for(let i=0;i<2;i++){
    const lo=min[i],hi=max[i]
    const extent=Math.max(.01,hi-lo)
    const bucket=2**(Math.ceil(8*Math.log2(extent*1.06))/8)
    const keep=compatible&&previous.span[i]<=extent*1.25
    if(keep&&lo>=previous.lower[i]&&hi<=previous.lower[i]+previous.span[i]){
      lower.push(previous.lower[i]);span.push(previous.span[i]);continue
    }
    const size=Math.max(bucket,keep?previous.span[i]:0)
    const texel=size/resolution
    // Headroom exceeds one texel at all supported resolutions, so snapping
    // down cannot clip the padded silhouette on either edge.
    const start=Math.floor(((lo+hi-size)/2)/texel)*texel
    lower.push(start);span.push(size)
  }
  return {lower,span,resolution}
}

const projectVertex=`
  uniform vec3 lightDirection,lightPosition;
  uniform bool finiteLight;
  uniform float ground,minDenominator;
  uniform vec2 lower,span;
  void main(){
    vec3 p=(modelMatrix*vec4(position,1.)).xyz;
    float h=max(0.,p.y-ground);
    vec3 toward=finiteLight?lightPosition-p:lightDirection;
    vec2 xy=p.xz-toward.xz*h/max(minDenominator,toward.y);
    gl_Position=vec4((xy-lower)/span*2.-1.,0.,1.);
  }
`
const maskFragment='void main(){gl_FragColor=vec4(1.,0.,0.,1.);}'
const quadVertex='varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
const accumulateFragment=`
  varying vec2 v;
  uniform sampler2D mask;
  uniform vec2 blur;
  uniform float weight;
  void main(){
    float occlusion=texture2D(mask,v).r*.28;
    occlusion+=.12*(texture2D(mask,v+vec2(blur.x,0.)).r+texture2D(mask,v-vec2(blur.x,0.)).r
      +texture2D(mask,v+vec2(0.,blur.y)).r+texture2D(mask,v-vec2(0.,blur.y)).r);
    occlusion+=.06*(texture2D(mask,v+blur).r+texture2D(mask,v-blur).r
      +texture2D(mask,v+vec2(blur.x,-blur.y)).r+texture2D(mask,v+vec2(-blur.x,blur.y)).r);
    gl_FragColor=vec4(occlusion*weight,0.,0.,0.);
  }
`

// Follow the live castShadow meshes, but use the welded body geometry when
// available instead of the more expensive UV seam-expanded render mesh.
// Meshes whose motion lives entirely in a custom GPU shader are excluded.
export function groundShadowCasters(figure){
  const casters=[]
  figure.group.updateMatrixWorld(true)
  figure.group.traverseVisible(obj=>{
    if(!obj.isMesh||!obj.castShadow||obj.isSkinnedMesh||obj.isInstancedMesh||!obj.geometry?.attributes.position||obj.userData.fiberLayer)return
    // Lock coverage is an ordinary Mesh whose shader reconstructs the
    // moving cards from path and lockId. Its CPU positions are the bind pose.
    const {geometry:surface,material}=obj
    if(surface.isInstancedBufferGeometry||surface.attributes.lockId&&surface.attributes.path)return
    if(material?.visible===false||Array.isArray(material)&&material.every(m=>!m.visible||m.transparent))return
    if(obj.material?.transparent&&!obj.material?.alphaTest)return
    const geometry=obj===figure.mesh&&figure.geometry?figure.geometry:obj.geometry
    casters.push({geometry,matrix:obj.matrixWorld})
  })
  return casters
}

export function createHDRIGroundShadow(renderer){
  const source=new T.Scene(),screen=new T.Scene(),camera=new T.Camera()
  const project=new T.ShaderMaterial({uniforms:{lightDirection:{value:new T.Vector3()},lightPosition:{value:new T.Vector3()},finiteLight:{value:false},minDenominator:{value:.08},ground:{value:0},
    lower:{value:new T.Vector2()},span:{value:new T.Vector2()}},vertexShader:projectVertex,fragmentShader:maskFragment,
    side:T.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false,blending:T.NoBlending})
  const blend=new T.ShaderMaterial({uniforms:{mask:{value:null},blur:{value:new T.Vector2()},weight:{value:0}},
    vertexShader:quadVertex,fragmentShader:accumulateFragment,depthWrite:false,depthTest:false,toneMapped:false,
    transparent:true,blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),blend)
  quad.frustumCulled=false;screen.add(quad)
  const lower=new T.Vector2(),span=new T.Vector2(),box=new T.Box3(),bounds=new T.Box3()
  let mask,combined,resolution=0,stableBounds=null,surface
  const proxies=[],casterBounds=new WeakMap()
  function allocate(size){
    if(size===resolution)return
    mask?.dispose();combined?.dispose()
    const params={minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,stencilBuffer:false,generateMipmaps:false}
    mask=new T.WebGLRenderTarget(size,size,params)
    // Half float accumulation prevents rounding each low-weight sample to an
    // 8-bit step. Older GPUs can still use a bounded unsigned-byte mask.
    const type=renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType
    combined=new T.WebGLRenderTarget(size,size,{...params,type})
    blend.uniforms.mask.value=mask.texture
    resolution=size
  }
  function setCasters(casters){
    bounds.makeEmpty()
    for(let i=0;i<casters.length;i++){
      const entry=casters[i],mesh=proxies[i]??new T.Mesh(entry.geometry,project)
      if(!proxies[i]){
        mesh.matrixAutoUpdate=false;mesh.frustumCulled=false
        proxies.push(mesh);source.add(mesh)
      }
      mesh.visible=true;mesh.geometry=entry.geometry;mesh.matrix.copy(entry.matrix)
      mesh.matrixWorldNeedsUpdate=true
      const geometry=entry.geometry
      // Wardrobe playback and partial body previews can rewrite positions
      // without refreshing geometry.boundingBox. Cache the actual local
      // vertex bounds by uploaded position version, not the rest-pose box.
      const position=geometry.attributes.position
      const version=position.isInterleavedBufferAttribute?position.data.version:position.version
      let cached=casterBounds.get(geometry)
      if(!cached||cached.position!==position||cached.version!==version||cached.array!==position.array){
        cached={position,version,array:position.array,box:new T.Box3().setFromBufferAttribute(position)}
        casterBounds.set(geometry,cached)
      }
      box.copy(cached.box).applyMatrix4(entry.matrix)
      bounds.union(box)
    }
    for(let i=casters.length;i<proxies.length;i++){
      // Don't hold onto removed wardrobe geometry.
      proxies[i].removeFromParent()
    }
    proxies.length=casters.length
  }
  function resetBounds(){stableBounds=null}
  function refresh(casters,{samples,resolution:size,ground=0,softness=1,strength=1,stabilizeBounds=false,wallShadows=false,ambient=1}){
    if(!casters.length||!samples.length){resetBounds();return null}
    setCasters(casters)
    if(bounds.isEmpty()||![bounds.min.x,bounds.min.y,bounds.min.z,bounds.max.x,bounds.max.y,bounds.max.z].every(Number.isFinite)){resetBounds();return null}
    const surfaceSamples=samples
    samples=samples.filter(s=>s.weight>0).map(sample=>groundShadowProjectionSample(sample,bounds))
    allocate(size)
    const max=new T.Vector2(bounds.max.x,bounds.max.z)
    lower.set(bounds.min.x,bounds.min.z)
    // Expand the map to cover the whole projected silhouette, not just feet.
    // A shallow-light clamp intentionally bounds extremely long shadows.
    for(const {direction,position,minDenominator} of samples)for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
      const [px,pz]=projectedGroundPoint([x,y,z],direction,ground,position,minDenominator)
      lower.x=Math.min(lower.x,px);lower.y=Math.min(lower.y,pz)
      max.x=Math.max(max.x,px);max.y=Math.max(max.y,pz)
    }
    const height=Math.max(.05,bounds.max.y-ground)
    const blurRadius=s=>Math.min(1.5,softness*Math.tan(Math.min(s.spread,1.05))*height*.45/Math.max(.35,s.localElevation))
    const padding=.08+Math.max(0,...samples.map(blurRadius))
    lower.addScalar(-padding);max.addScalar(padding)
    if(stabilizeBounds){
      stableBounds=stableShadowBounds(lower.toArray(),max.toArray(),size,stableBounds)
      lower.fromArray(stableBounds.lower);span.fromArray(stableBounds.span)
    }else{
      resetBounds();span.copy(max).sub(lower)
    }
    project.uniforms.lower.value.copy(lower);project.uniforms.span.value.copy(span)
    project.uniforms.ground.value=ground
    const oldTarget=renderer.getRenderTarget(),oldColor=renderer.getClearColor(new T.Color()),oldAlpha=renderer.getClearAlpha()
    const auto=renderer.autoClear,shadows=renderer.shadowMap.enabled
    try{
      renderer.autoClear=false;renderer.shadowMap.enabled=false
      renderer.setClearColor(0,0)
      renderer.setRenderTarget(combined);renderer.clear(true,false,false)
      for(const sample of samples){
        project.uniforms.lightDirection.value.fromArray(sample.direction)
        project.uniforms.finiteLight.value=!!sample.position
        if(sample.position)project.uniforms.lightPosition.value.fromArray(sample.position)
        project.uniforms.minDenominator.value=sample.minDenominator
        renderer.setRenderTarget(mask);renderer.clear(true,false,false)
        renderer.render(source,camera)
        const radius=blurRadius(sample)
        blend.uniforms.blur.value.set(radius/span.x,radius/span.y)
        blend.uniforms.weight.value=sample.weight
        renderer.setRenderTarget(combined)
        renderer.render(screen,camera)
      }
    }finally{
      renderer.setRenderTarget(oldTarget);renderer.setClearColor(oldColor,oldAlpha)
      renderer.autoClear=auto;renderer.shadowMap.enabled=shadows
    }
    const walls=wallShadows?(surface??=createHDRISurfaceShadow(renderer)).refresh(source,bounds,surfaceSamples,size,softness,ambient):null
    return {texture:combined.texture,lower:lower.clone(),span:span.clone(),strength,walls}
  }
  return {refresh,resetBounds,dispose(){
    source.clear();proxies.length=0;project.dispose();blend.dispose();quad.geometry.dispose()
    mask?.dispose();combined?.dispose();surface?.dispose()
  }}
}
