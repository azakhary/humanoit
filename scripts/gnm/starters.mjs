// Draws the starter faces of the GNM body from how people differ. Faces nobody has.
//   node scripts/gnm/starters.mjs gnm-face.bin src/gnm/head/starters.json
import {readFile,writeFile} from 'node:fs/promises'
import {unpackArchive} from '../../src/gnm/format.js'
import {normal,readPeople} from '../../src/gnm/likeness/people.js'

// Group of people, as gnm-people.mjs counts them (women then men, each Middle Eastern,
// Asian, white, black), a seed, and eyes in the terms of eye-form.js. The population says
// little about lids, so every face has eyes of its own.
const faces={
  juno:[0,8,{width:.5,height:.4,tilt:.6,show:.15}],
  rowan:[6,32,{height:-.6,tilt:-.7,hood:.6,fold:.4,show:-.2}],
  imani:[3,5,{width:.6,height:.2,tilt:.7,show:.1}],
  soren:[6,31,{width:-.1,height:-.3,tilt:-.2,hood:.3,show:-.1}],
  mei:[1,5,{width:-.1,height:-.2,tilt:.9,show:-.7,fold:.6,corner:.7}],
  tomas:[5,21,{width:.1,height:-.3,tilt:.4,show:-.4,fold:.4,corner:.3}],
  amara:[3,1,{width:.3,height:-.1,tilt:.3,show:.1,fold:.2,hood:.2}],
  elias:[7,28,{width:.2,height:-.3,tilt:.1,hood:.25}],
  yuna:[1,4,{width:.2,height:.3,tilt:.6,show:-.3,fold:.3,corner:.35}],
  omar:[4,26,{width:.4,height:-.2,lower:.2,show:-.1,fold:.2,hood:.3}],
  freya:[2,12,{width:.3,height:.4,tilt:.2,show:.3,fold:-.3}],
  dario:[4,25,{width:.2,tilt:-.5,hood:.1}]
}
// A bald head without a voice or clothes reads as a man's sooner than as a woman's, so each
// face lies this much of the way from its group to beyond it, away from the other sex, and
// keeps this share of the spread within it.
const lean=.8,spread=.8,farthest=2

const [source,output]=process.argv.slice(2)
if(!output){
  console.error('Usage: node scripts/gnm/starters.mjs gnm-face.bin starters.json')
  process.exit(2)
}
const people=readPeople(unpackArchive(await readFile(source)))
const [women,men]=people.sexes.map(groups=>groups[0].map((_,k)=>groups.reduce((s,m)=>s+m[k],0)/groups.length))
const out=Object.fromEntries(Object.entries(faces).map(([name,[group,seed,eyes]])=>{
  const random=normal(seed),side=group<people.middles.length/2?lean:-lean
  const place=Array.from(people.middles[group],(v,k)=>v+side*(women[k]-men[k])/2+spread*Math.max(-farthest,Math.min(farthest,random())))
  const {shape,points}=people.at(place),short=list=>Array.from(list,v=>+v.toFixed(3))
  return [name,{shape:short(shape),eyes,points:short(points)}]
}))
await writeFile(output,'{\n'+Object.entries(out).map(([name,person])=>JSON.stringify(name)+':'+JSON.stringify(person)).join(',\n')+'\n}\n')
