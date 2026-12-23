import {Box3,Matrix4,Vector3} from 'three'
import {topology} from '../math/mesh.js'

const panels=new WeakMap(),identity=new Matrix4(),point=new Vector3()

// Receivers write directly in figure space. Providers may have a local transform.
export function createGarmentSurface(mesh,options={}){
  const g=mesh.geometry,attr=g.attributes.position,index=g.index
  let s=panels.get(mesh)
  if(!s||s.geometry!==g||s.index!==index?.array||s.indexVersion!==index?.version||s.count!==attr.count){
    s={geometry:g,index:index?.array,indexVersion:index?.version,count:attr.count,
      indices:index?.array??Uint32Array.from({length:attr.count},(_,i)=>i),
      bounds:new Box3(),matrix:new Matrix4(),geometryVersion:0}
    panels.set(mesh,s)
  }
  const matrix=options.matrix??identity,version=options.geometryVersion??attr.version
  if(options.fresh||s.attr!==attr||s.source!==attr.array||s.version!==version||!s.matrix.equals(matrix)){
    s.matrix.copy(matrix)
    s.source=attr.array;s.attr=attr;s.version=version
    if(matrix.equals(identity)&&!attr.isInterleavedBufferAttribute&&attr.itemSize===3&&!attr.normalized){
      // Decoded playback borrows a different array on each frame. Keep
      // the BVH's backing store stable across those swaps.
      if(options.borrowed){
        s.positions=s.buffer??=new Float32Array(attr.count*3)
        s.positions.set(attr.array)
      }else s.positions=attr.array
    }else{
      s.positions=s.buffer??=new Float32Array(attr.count*3)
      for(let i=0;i<attr.count;i++)point.fromBufferAttribute(attr,i).applyMatrix4(matrix).toArray(s.positions,i*3)
    }
    s.bounds.setFromArray(s.positions)
    s.geometryVersion++
  }
  s.ownerId=options.ownerId??mesh.uuid
  s.panelId=options.panelId??mesh.uuid
  s.layerVersion=options.layerVersion??s.ownerId
  s.visible=mesh.visible!==false&&options.visible!==false
  s.provides=options.provides!==false
  s.receives=options.receives??!!options.directions
  s.regions=options.regions
  s.halfThickness=options.solid?0:(options.thickness??0)/2
  s.directions=options.directions
  s.mobility=options.mobility
  if(s.receives)s.topology=options.topology??s.topology??topology(attr.count,s.indices)
  return s
}

export function createLayerRegistry(){
  const panels=[]
  return {
    get size(){return panels.length},
    beginFrame(){panels.length=0},
    register(surfaces){
      for(const s of surfaces)if(s.visible&&s.provides&&s.indices.length>=3)panels.push(s)
    },
    query(target,reach=.045){
      if(!target.visible||!target.receives)return []
      const box=target.bounds.clone().expandByScalar(reach)
      return panels.filter(s=>s.ownerId!==target.ownerId&&s.visible&&s.provides&&
        (!s.regions||!target.regions||(s.regions&target.regions))&&box.intersectsBox(s.bounds))
    }
  }
}
