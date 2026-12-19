// Relative controls, not replacement identities. Keep unrelated project fields intact.
export const bodyRecipes={
  Lean:{shoulder:2,chest:0,waist:-9,hip:-6,upper:-8,lower:-5,thigh:-8,calf:-5,ribDepth:-5,waistDepth:-8,seatDepth:-5},
  Athletic:{shoulder:10,chest:8,waist:-8,hip:-3,upper:12,lower:8,thigh:8,calf:7,ribDepth:6,waistDepth:-5,seatDepth:0},
  Broad:{shoulder:17,chest:18,waist:5,hip:1,upper:18,lower:13,thigh:13,calf:10,ribDepth:12,waistDepth:5,seatDepth:2},
  Soft:{shoulder:0,chest:5,waist:15,hip:12,upper:5,lower:4,thigh:14,calf:5,ribDepth:6,waistDepth:15,seatDepth:12},
  Neutral:{shoulder:0,chest:0,waist:0,hip:0,upper:0,lower:0,thigh:0,calf:0,ribDepth:0,waistDepth:0,seatDepth:0}
}
export const ageRecipes={
  'Young adult':{skinLines:10,skinDry:8,skinSpots:3,skinEye:15,skinRoughness:46,skinTexture:52,skinMottle:23,skinOil:35},
  'Mature adult':{skinLines:42,skinDry:30,skinSpots:18,skinEye:35,skinRoughness:58,skinTexture:70,skinMottle:42,skinOil:21},
  'Older adult':{skinLines:85,skinDry:63,skinSpots:46,skinEye:56,skinRoughness:69,skinTexture:87,skinMottle:59,skinOil:12}
}
export const skinKeys=[...new Set([...Object.keys(ageRecipes['Young adult']),'skinFreckles','skinBodySpots','skinScatter','skinCavity','skinPoreScale','skinNormal','skinPatchTone','skinMelanin','skinWarmth'])]
export const bodyKeys=Object.keys(bodyRecipes.Neutral)
export function cleanRecipe(input,bodyFields,skinFields){
  if(!input||typeof input!=='object')throw Error('Invalid character recipe.')
  function check(source,fields,keys){
    const out={}
    for(const field of fields){
      const value=source?.[field.id]
      if(keys.includes(field.id)&&Number.isFinite(value))out[field.id]=Math.max(field.min,Math.min(field.max,value))
    }
    return out
  }
  return {body:check(input.body,bodyFields,bodyKeys),skin:check(input.skin,skinFields,skinKeys),
    ...(Number.isFinite(input.muscle)?{muscle:Math.max(0,Math.min(100,input.muscle))}:{})}
}
