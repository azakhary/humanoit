// What Solve appearance reads and keeps of the skin in a photo of a person whose face and
// expression were fitted. The folds and the stubble of the photo are told from the skin itself.
import {estimate,eyeColor} from '../../app/appearance/solve.js'
import {probe} from '../../app/appearance/projection.js'
import {saveAsset} from '../../app/storage.js'
import {lashSettings} from '../../portrait/head-properties.js'
import {paintEye} from '../../portrait/eye-settings.js'
import {finish} from '../head/finish.js'
import {beardOf,renderTones,shaved,stubble,tones,withoutFolds} from './photo-skin.js'
import {expressionFolds,keepFolds} from './expression-folds.js'

// What each part of the face weighs in the match. No single patch tells how dark the skin is.
const weights={face:7,lip:2}
// The iris of these eyes shows its colour brighter and less muted than the shared one.
const irisTone={gain:1,chroma:1.6,darkest:4}
const eyes=['eyeColor','eyeIrisDepth',...Object.keys(finish.eyes)]
const lids={468:[33,133,159,145],473:[263,362,386,374]}

// Lids closed in the photo would lend the iris the colour of skin.
function withoutShutEyes(data,toPixel){
  const points={...data.points}
  for(const [id,marks] of Object.entries(lids)){
    if(!points[+id+4])continue
    const [from,to,upper,lower]=marks.map(i=>toPixel(points[i])),span=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
    if(span(upper,lower)<.12*span(from,to))delete points[+id+4]
  }
  return {...data,points}
}

export function skinReader(ctx,pair){
  let beard=0,folds,goal,test
  return {
    measure(atlas){
      const seen=tones(atlas)
      beard=stubble(atlas,seen)
      return goal={...(beard?shaved(seen,beard):seen),weights}
    },
    // The first guess for the look, from skin without folds. This head has settings of its own
    // for skin, lips, eyes and lashes, and the dark of its lash line stands for no make-up.
    look({base,atlas,data,toPixel,skinOnly,model,uv}){
      test=probe(ctx,pair.item(),uv)
      // Expression maps bring the folds back. Without them the skin has to keep them.
      folds=base.faceFidelity===true&&
        expressionFolds(atlas,test.read({...base,posedMaps:false},model,atlas=>atlas),ctx.stage.figure.surface.motion.weights)
      const bare=folds?withoutFolds(atlas,folds.rest):atlas,look={...estimate(base,bare,goal,data,toPixel,skinOnly),...finish.skin}
      if(skinOnly)return look
      if(!base.lipMap)Object.assign(look,finish.lips)
      for(const key of ['eyeSource','eyeSides','creatorMakeup',...eyes])if(key in base)look[key]=structuredClone(base[key]);else delete look[key]
      const iris=eyeColor(withoutShutEyes(data,toPixel),toPixel,irisTone)
      if(iris){
        look.eyeSource='studio'
        for(const [key,value] of Object.entries({eyeColor:iris,eyeIrisDepth:60,...finish.eyes}))paintEye(look,'both',key,value)
      }
      return {...look,creatorLashes:lashSettings({...base.creatorLashes,...finish.lashes})}
    },
    // The goal is shaved skin, which a beard in the render would have the skin make up for.
    probe:()=>({read:(look,model)=>test.read({...look,beardDensity:0,beardMustacheDensity:0},model,renderTones)}),
    dispose:()=>test?.dispose(),
    async keep(state,{base,improved,skinOnly}){
      // What did not improve is thrown away, and a kept picture would stay in the browser.
      if(!improved)return state
      const fitted=skinOnly?state:{...state,look:{...state.look,...beardOf(base,beard)}}
      return folds?keepFolds(fitted,folds.depths,goal.face,saveAsset):fitted
    }
  }
}
