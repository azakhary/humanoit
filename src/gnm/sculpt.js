// Humanoit's body sculpt on the resting GNM body. Its fields are written for a standing
// body of about 1.7 m, which the neutral GNM body is, with the hands and feet where
// canonical.js puts them.
import {createSculptor} from '../epic/sculpt.js'
import {shapeBreasts} from '../epic/breasts.js'
import {shapeGlutes} from '../epic/glutes.js'
import {shapeProportions} from '../epic/proportions.js'
import {shapeContour} from '../epic/contour.js'
import {applySurveyCorrection} from '../survey/correct.js'

// The most forward point of either side of the chest.
export function chestTips(anchor){
  return [1,-1].map(side=>{
    let tip,front=-Infinity
    for(let i=0;i<anchor.length;i+=3){
      const [x,y,z]=[side*anchor[i],anchor[i+1],anchor[i+2]]
      if(x>.05&&x<.14&&y>1.14&&y<1.3&&z>front){front=z;tip=i/3}
    }
    return tip
  })
}

export function createBodySculpt(body){
  // The girths are measured again by shape.js, so the shared sculpt has none to follow.
  const data={...body,contours:[]},chest={...data,contours:{2:{vertex:chestTips(body.anchor)}}},refine=createSculptor(data)
  return (rest,detail={})=>{
    const {breasts,glutes,proportions,proportionVersion=1,localContours,survey,...local}=detail
    let shaped=refine(rest,local,null,false)
    if(survey)shaped=applySurveyCorrection(data,shaped,{survey},false)
    if(breasts)shaped=shapeBreasts(chest,shaped,breasts)
    if(glutes)shaped=shapeGlutes(data,shaped,glutes)
    shaped=shapeProportions(data,shaped,proportions,proportionVersion)
    return shapeContour(data,shaped,localContours)
  }
}
