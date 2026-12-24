// Google's GLR head landmark model, the vertices of the GNM body that its landmarks
// stand for, and how the heads of people differ, in one archive for the browser.
import {packArchive,unpackArchive} from '../src/gnm/format.js'
import {gnmSource} from './gnm-source.mjs'
import {reader} from './gnm-convert.mjs'
import {bodyOfHead} from './gnm-expressions.mjs'
import {describePeople} from './gnm-people.mjs'

// model.tflite, its metadata.json, gnm_openxr_head.npz, identity_decoder_model.npz and the
// converted gnm.bin.
export function convertLandmarks(model,metadata,headNpz,samplerNpz,bodyBytes){
  const info=JSON.parse(new TextDecoder().decode(metadata)),[{tasks}]=info.signatures
  const {landmark_indices:marks}=tasks.find(task=>task.name==='landmarks').landmarks
  const {roi_size:{width,height},expansion_factor:margin}=info.roi_info
  if(width!==height)throw Error('The GNM landmark model expects another picture.')
  const read=reader(headNpz,'GNM expression head'),map=bodyOfHead(read,unpackArchive(bodyBytes))
  return packArchive({
    model:'GLR head landmarks 4.0, small',license:'Apache-2.0',publisher:'Google',source:gnmSource.landmarks.page,
    size:width,margin
  },{network:new Uint8Array(model),vertices:Uint32Array.from(marks,i=>map[i]),
    ...describePeople(samplerNpz,{names:read('identity_names').data,basis:read('vertex_identity_basis').data,map},bodyBytes)})
}
