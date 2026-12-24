// Marks on the chin and on the cheeks, by where they lie in the reference frame, in millimetres.
const places={chin:([x,y,z])=>Math.abs(x)<30&&y<-86&&y>-108&&z>80,cheeks:([x,y,z])=>Math.abs(x)>25&&Math.abs(x)<52&&y<-14&&y>-42&&z>85}
const width=320

// How surely a chin that throws back this share of the light of the cheeks has stubble, from
// 0 to 1. In Google's sample photos bare chins measure .73 to .83 and those of men .23 to .56.
export const stubbled=light=>Math.max(0,Math.min(1,(.65-light)/.2))
// The light a chin throws back as a share of that of the cheeks.
export function chinLight(image,flip,{uv,ratio},{chart,vertexCount},points){
  const height=Math.round(width/ratio),canvas=Object.assign(document.createElement('canvas'),{width,height}),g=canvas.getContext('2d',{willReadFrequently:true})
  if(flip){g.translate(width,0);g.scale(-1,1)}
  g.imageSmoothingQuality='high';g.drawImage(image,0,0,width,height)
  const {data}=g.getImageData(0,0,width,height)
  const light=inside=>{
    const seen=points.local.flatMap((i,k)=>{
      if(i>=vertexCount||!inside([1000*chart[3*i],1000*chart[3*i+1]-1600,1000*chart[3*i+2]]))return []
      const x=Math.round(uv[2*k]*height+width/2),y=Math.round((.5-uv[2*k+1])*height)
      if(x<0||y<0||x>=width||y>=height)return []
      return [[.2126,.7152,.0722].reduce((s,w,c)=>s+w*(data[4*(y*width+x)+c]/255)**2.2,0)]
    })
    return seen.reduce((s,v)=>s+v,0)/seen.length
  }
  return light(places.chin)/light(places.cheeks)
}
