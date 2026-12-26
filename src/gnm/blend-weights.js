const f=Math.fround
// The blend pad interpolates the two adjacent donors by angle. Marker size changes only the
// central dead zone, which is one pixel at radius 150.
export function blendWeights(x,y,size=1){
  if(![x,y,size].every(Number.isFinite)||!(size>0))throw new RangeError('Invalid manipulator position')
  const weights=[0,0,0],radius=Math.hypot(x,y)
  if(radius*size<=1/150)return weights
  const sector=Math.atan2(-x,-y)*1.5/Math.PI+3
  const i=Math.floor(sector),t=sector-i,strength=Math.min(radius,1)
  weights[i%3]=f(strength*(1-t))
  weights[(i+1)%3]=f(strength*t)
  return weights
}
