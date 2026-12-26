// The vertices and joints that the face tools work on.
import {block} from './places.js'

// Joints of the face tools: the head, both dental arches, the jaw hinge and its
// skin, and the two eyes.
export const joints={head:0,upper:1,hinge:2,lower:3,jaw:4,eyeLeft:5,eyeRight:6}
const jointCount=7
export const range=([start,count])=>Array.from({length:count},(_,i)=>start+i)
const teeth=[block.lowerTeeth,block.tongue,block.upperTeeth].flatMap(range)
const eyes=[block.leftEye,block.rightEye].map(parts=>parts.flatMap(range))
// Published vertex of every vertex of the head tables.
export const published=Int32Array.from([...range([block.first,block.skin]),...teeth,...eyes[0],...eyes[1]])
// Where each part starts among them, and how many there are.
export const layout={joints:jointCount,head:block.skin,eye:eyes[0].length,left:block.skin+teeth.length,
  right:block.skin+teeth.length+eyes[0].length,count:published.length}
