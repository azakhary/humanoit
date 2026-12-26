// What a model file of this body holds.
import {BufferAttribute,Matrix4,Vector3} from 'three'
import {poseRaw} from '../rig/pose-review.js'
import {fiberState} from '../portrait/fiber-light.js'

// This body has no facial skeleton. Its head moves as one piece, and its skin keeps the weights
// of the posed export. The face moves by shapes, taken from the face that the editor draws.
export function createAssembly({head,baseIndex,jointNames}){
  const headJoint=jointNames.indexOf('head')
  function hold(geometry){
    const count=geometry.attributes.position.count
    geometry.setAttribute('skinIndex',new BufferAttribute(Uint16Array.from({length:4*count},(_,i)=>i%4?0:headJoint),4))
    geometry.setAttribute('skinWeight',new BufferAttribute(Float32Array.from({length:4*count},(_,i)=>i%4?0:1),4))
  }
  // The skin of an export has a copy of a vertex for every seam in its texture.
  const corners=positions=>Float32Array.from({length:3*baseIndex.length},(_,k)=>positions[3*baseIndex[Math.floor(k/3)]+k%3])
  return function assemble({root,bones,skeleton},{model,portrait,shapes}={}){
    const bind=bones.map(j=>({position:j.position.clone(),quaternion:j.quaternion.clone(),scale:j.scale.clone()}))
    const parts=portrait?drawnParts(portrait):new Map(),moved=shapes&&expressionShapes(head,model,portrait,parts,shapes,corners)
    function skin(geometry,name){
      if(parts.has(name))hold(geometry)
      const deltas=moved?.get(name)
      if(!deltas)return
      geometry.morphTargetsRelative=true
      geometry.morphAttributes.position=deltas.map((delta,n)=>Object.assign(new BufferAttribute(delta,3),{name:shapes[n].name}))
    }
    return {root,bones,skeleton,bind,count:bones.length,stats:{joints:bones.length,body:bones.length,face:0,shared:0},
      skin,moved:name=>moved?.get(name),expression(){},limitations:[...shapes?[]:['The face stays neutral'],'The eyes and the jaw have no joints']}
  }
}

// Eyes, teeth, lashes and brows by name. The export moves fibres with the triangle they grow on.
// That holds for all but the lashes: the rim of these lids turns over as the eye opens wide.
function drawnParts({face}){
  const parts=new Map(),follows=({faceFibers,portraitPreview})=>portraitPreview||faceFibers&&faceFibers.layer!=='lashes'
  face.traverse(mesh=>{if(mesh.isMesh&&mesh.visible&&!follows(mesh.userData))parts.set(mesh.name,mesh)})
  return parts
}

// How far each expression moves the skin and every part, as three numbers for each vertex.
function expressionShapes(head,model,portrait,parts,shapes,corners){
  const play=head.player(model),place=new Matrix4(),point=new Vector3(),figure=portrait.group.parent
  const drawn=()=>[...parts.values()].map(mesh=>{
    mesh.updateWorldMatrix(true,false)
    fiberState(mesh)?.pose?.sync()
    place.copy(figure.matrixWorld).invert().multiply(mesh.matrixWorld)
    const out=mesh.geometry.attributes.position.array.slice()
    for(let i=0;i<out.length;i+=3)point.fromArray(out,i).applyMatrix4(place).toArray(out,i)
    return out
  })
  const show=({head,positions})=>{portrait.moveEyes(head,positions);return [corners(positions),...drawn()]}
  const names=['Fitted body',...parts.keys()],rest=show(model),moved=new Map(names.map(name=>[name,[]]))
  for(const {channels} of shapes)show(play(poseRaw(head.rawControls,channels))).forEach((posed,n)=>{
    // Below a micrometre is rounding, and a still vertex takes no room in the file.
    moved.get(names[n]).push(posed.map((v,i)=>Math.abs(v-rest[n][i])<1e-6?0:v-rest[n][i]))
  })
  show(model)
  return moved
}

// Eyes, teeth and tongue are drawn on their own, so their vertices in the skin belong to no face.
export function trimExport(geometry){
  const index=geometry.index.array,at=new Map()
  for(const i of index)if(!at.has(i))at.set(i,at.size)
  geometry.setIndex(Array.from(index,i=>at.get(i)))
  for(const [name,{array,itemSize}] of Object.entries(geometry.attributes)){
    const kept=new array.constructor(at.size*itemSize)
    for(const [i,k] of at)kept.set(array.subarray(i*itemSize,(i+1)*itemSize),k*itemSize)
    geometry.setAttribute(name,new BufferAttribute(kept,itemSize))
  }
}
