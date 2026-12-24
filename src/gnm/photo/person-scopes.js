import {anatomy} from '../../head/anatomy.js'
import {hasLocal,setFaceBlend} from '../../head/operations.js'
import {setFaceIdentity} from '../../app/face-recipe.js'

const regions={eyes:['eye_L','eye_R'],mouth:['mouth']},sliders={eyes:anatomy.Eyes,mouth:anatomy.Lips}
// Puts the person on the whole face of a state, or on the part the scope names. What was
// edited there before stays under it, and the sliders of the lids or lips, which act on
// top, are cleared.
export function wearPerson(state,scope,id){
  if(!regions[scope])return setFaceIdentity(state,id)
  const {head}=state,before=structuredClone(head)
  // Another photo takes the place of the last one.
  if(!hasLocal(head))for(const region of regions[scope])delete before.blend?.[region]
  const items=()=>[{preset:id,weight:1}]
  setFaceBlend(head,before,regions[scope][0],items())
  // The two sides of a person differ, so nothing is mirrored.
  for(const region of regions[scope]){head.blend[region]=items();head.blendModes[region]='both';head.blendSides[region]=false}
  for(const side of Object.values(head.anatomy??{}))for(const {id} of sliders[scope])delete side[id]
}
