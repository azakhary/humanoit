import {SRGBColorSpace,WebGLRenderTarget} from 'three'

// An offscreen picture drawn as the screen is. Three.js picks other shaders for a plain
// target, and the skin shader takes many seconds to compile. The renderer encodes colour
// in the shader for this kind of target, as it does for the canvas, so its texture must
// not encode again.
export function screenTarget(width,height,options){
  const target=new WebGLRenderTarget(width,height,{colorSpace:SRGBColorSpace,internalFormat:'RGBA8',...options})
  target.isXRRenderTarget=true
  return target
}
