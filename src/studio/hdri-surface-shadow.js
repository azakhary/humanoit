// A depth atlas from the same posed caster meshes as the floor silhouettes.
// Each light only needs one depth render, regardless of the number of walls.
import * as T from 'three'
export function surfaceAtlasLayout(count,resolution){
  const grid=Math.ceil(Math.sqrt(Math.max(1,count)))
  const tile=Math.max(32,Math.floor(resolution/grid))
  return {grid,tile,size:grid*tile}
}
export function surfaceShadowCamera(sample,bounds){
  const sphere=bounds.getBoundingSphere(new T.Sphere()),center=sphere.center
  const radius=Math.max(.025,sphere.radius)*1.12
  const position=sample.position?new T.Vector3(...sample.position):null
  const direction=new T.Vector3(...(sample.localDirection??sample.direction))
  let camera
  if(position){
    const distance=position.distanceTo(center)
    if(distance<radius*.9)return null // inside the caster, no meaningful depth projection
    const angle=Math.asin(Math.min(.99,radius/distance))
    camera=new T.PerspectiveCamera(T.MathUtils.radToDeg(2*angle),1,Math.max(.005,distance-radius),Math.max(250,distance+radius+200))
    camera.position.copy(position)
  }else{
    camera=new T.OrthographicCamera(-radius,radius,radius,-radius,.01,400)
    camera.position.copy(center).addScaledVector(direction,150)
  }
  const view=center.clone().sub(camera.position).normalize()
  if(Math.abs(view.y)>.98)camera.up.set(0,0,1)
  camera.lookAt(center);camera.updateMatrixWorld(true)
  return camera
}
export function createHDRISurfaceShadow(renderer){
  const data=new Float32Array(64*7*4)
  const info=new T.DataTexture(data,7,64,T.RGBAFormat,T.FloatType)
  const depth=new T.MeshDepthMaterial({side:T.DoubleSide})
  depth.colorWrite=false
  let atlas,allocated=0
  function allocate(size){
    if(size===allocated)return
    atlas?.dispose()
    atlas=new T.WebGLRenderTarget(size,size,{depthBuffer:true,stencilBuffer:false,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,
      depthTexture:new T.DepthTexture(size,size,T.UnsignedIntType)})
    allocated=size
  }
  function refresh(source,bounds,samples,resolution,softness,ambient){
    if(!samples.length)return null
    const {grid,tile,size}=surfaceAtlasLayout(samples.length,resolution)
    allocate(size)
    const oldTarget=renderer.getRenderTarget(),oldFace=renderer.getActiveCubeFace(),oldLevel=renderer.getActiveMipmapLevel()
    const auto=renderer.autoClear,shadows=renderer.shadowMap.enabled,material=source.overrideMaterial
    try{
      renderer.autoClear=false;renderer.shadowMap.enabled=false;source.overrideMaterial=depth
      atlas.viewport.set(0,0,size,size)
      renderer.setRenderTarget(atlas);renderer.clear(false,true,false)
      samples.forEach((s,i)=>{
        const camera=surfaceShadowCamera(s,bounds),at=i*28
        data.fill(0,at,at+28)
        // Even a light too close to rasterize contributes unoccluded fill.
        data.set([...(s.position??[0,0,0]),s.position?1:0],at+16)
        data.set([...(s.localDirection??s.direction),s.surfaceWeight],at+20)
        data.set([softness*Math.min(12,s.spread*tile*.12),camera?1:0,0,0],at+24)
        if(!camera)return
        data.set(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements,at)
        atlas.viewport.set(i%grid*tile,Math.floor(i/grid)*tile,tile,tile)
        renderer.setRenderTarget(atlas);renderer.render(source,camera)
      })
      info.needsUpdate=true
    }finally{
      atlas.viewport.set(0,0,size,size)
      source.overrideMaterial=material;renderer.setRenderTarget(oldTarget,oldFace,oldLevel)
      renderer.autoClear=auto;renderer.shadowMap.enabled=shadows
    }
    return {texture:atlas.depthTexture,info,count:samples.length,grid,tile,size,ambient}
  }
  return {refresh,dispose(){atlas?.dispose();info.dispose();depth.dispose()}}
}
