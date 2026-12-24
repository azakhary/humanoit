// Humanoit's procedural teeth and gums in the mouth of the GNM head. The arches are
// placed where the published ones lie and ride on the same jaws, with the published
// tongue between them.
import {Matrix4,Vector3} from 'three'
import {basis,jawMatrix} from '../../head/dental-frame.js'
import {smooth} from '../../math/mesh.js'
import {arches,block} from './places.js'

const first=block.lowerTeeth[0]
// Where the edges of the front teeth meet, as drawn and in this mouth, in metres.
const drawn=new Vector3(0,1.5356,.1165),placed=new Vector3(.0002,1.5314,.1395),size=1.05

// base holds the resting teeth, tongue and gums; triangles are counted from there.
export function createTeeth(base,triangles){
  const place=new Matrix4().makeTranslation(placed).scale(new Vector3(size,size,size))
    .multiply(new Matrix4().makeTranslation(drawn.clone().negate()))
  const jaws=[arches.upper,arches.lower].map(row=>{
    const ids=row.map(id=>id-first),{matrix,width,depth}=basis(base,ids)
    return {ids,inverse:matrix.invert().multiply(place).elements,width,depth}
  })
  const start=block.tongue[0]-first,end=start+block.tongue[1]
  const teeth=triangles.filter((_,k)=>{const j=k-k%3;return [0,1,2].every(c=>triangles[j+c]>=start&&triangles[j+c]<end)})
  // The tongue's height in the shared atlas says how freely it moves: the back is
  // tied to the throat.
  const toothUV=new Float32Array(2*base.length/3).fill(.9)
  for(let i=start;i<end;i++)toothUV[2*i+1]=.34+.24*smooth(.064,.092,base[3*i+2])
  const inverse=place.clone().invert(),p=new Vector3(),teethBase=new Float32Array(base.length)
  for(let i=0;i<base.length;i+=3)p.fromArray(base,i).applyMatrix4(inverse).toArray(teethBase,i)
  // How the lower arch lies against the upper one while the mouth rests.
  const closed=points=>{
    const [upper,lower]=jaws.map(jaw=>jawMatrix(jaw,points))
    return upper.invert().multiply(lower).elements
  }
  // This head opens the corners of its mouth further than its cheeks cover the side teeth.
  return {layout:{teeth,toothUV,teethBase,jaws,corridor:1},closed}
}
