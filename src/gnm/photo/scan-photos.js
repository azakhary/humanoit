import {AmbientLight,Box3,BufferAttribute,DirectionalLight,Group,Mesh,MeshStandardMaterial,PerspectiveCamera,Raycaster,Scene,SRGBColorSpace,Vector2,Vector3,WebGLRenderer} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {readLocalGLB} from '../../wardrobe/import.js'
import {findHead} from './find-head.js'

// Reads a head from a GLB or OBJ, whatever its units, and tells nothing about its pose.
async function readScan(file){
  let root
  if(/\.obj$/i.test(file.name)){
    const {OBJLoader}=await import('three/addons/loaders/OBJLoader.js')
    root=new OBJLoader().parse(await file.text())
  }else root=await readLocalGLB(file)
  const group=new Group()
  root.updateMatrixWorld(true)
  root.traverse(part=>{
    if(!part.isMesh)return
    const geometry=part.geometry.clone(),[material]=[part.material].flat()
    // Packed coordinates cannot hold the size and place of the part.
    for(const name of ['position','normal']){
      const from=geometry.attributes[name],v=new Vector3()
      if(!from)continue
      const plain=new Float32Array(3*from.count)
      for(let i=0;i<from.count;i++)v.fromBufferAttribute(from,i).toArray(plain,3*i)
      geometry.setAttribute(name,new BufferAttribute(plain,3))
    }
    geometry.applyMatrix4(part.matrixWorld)
    if(!geometry.attributes.normal)geometry.computeVertexNormals()
    group.add(new Mesh(geometry,new MeshStandardMaterial({color:material?.map?'#fff':'#c69a82',map:material?.map??null,
      vertexColors:!!geometry.attributes.color,roughness:.75,side:2})))
  })
  if(!group.children.length)throw Error('That file has no mesh.')
  return group
}

const size=768,sides=[0,-38,38]
// Photographs a scan of a head from the front and from both sides, so that it can be
// fitted as photos are. trace(f, u, v) says which place of the scan picture f shows there.
export async function photographScan(file,progress){
  const scan=await readScan(file),scene=new Scene()
  let renderer
  try{
    renderer=new WebGLRenderer({antialias:true,alpha:false})
    renderer.setSize(size,size,false);renderer.outputColorSpace=SRGBColorSpace
    scene.add(scan,new AmbientLight('#fff',1.1))
    const lamps=[[.6,.8,1,1.6],[-.9,.3,.8,.9]].map(([x,y,z,power])=>{
      const lamp=new DirectionalLight('#fff',power)
      lamp.position.set(x,y,z)
      return lamp
    })
    renderer.setClearColor('#8b8d92')
    const box=new Box3().setFromObject(scan),span=box.getSize(new Vector3()),middle=box.getCenter(new Vector3())
    const camera=new PerspectiveCamera(20,1,span.length()/1000,span.length()*100);camera.add(...lamps);scene.add(camera)
    for(const lamp of lamps){scene.add(lamp.target);camera.add(lamp.target)}
    // Looks at a sphere of this radius, turned about the axis that points up on the scan.
    function shoot(turn,at,radius,upright){
      const d=radius/Math.sin(Math.PI/18),away=new Vector3(Math.sin(turn),0,Math.cos(turn)),up=new Vector3(0,1,0)
      if(!upright){away.set(Math.sin(turn),-Math.cos(turn),0);up.set(0,0,1)}
      camera.up.copy(up);camera.position.copy(at).addScaledVector(away,d);camera.lookAt(at);camera.updateMatrixWorld()
      renderer.render(scene,camera)
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=size
      canvas.getContext('2d').drawImage(renderer.domElement,0,0)
      canvas.camera=camera.clone(false)
      return canvas
    }
    // A bust shows its head in the upper part. The front is where the marks are surest.
    let best
    for(const upright of [true,false]){
      const tall=upright?span.y:span.z,wide=Math.max(upright?span.z:span.y,span.x),radius=.62*Math.min(tall,1.6*wide)
      const at=middle.clone();at[upright?'y':'z']+=tall/2-Math.min(tall/2,radius*.8)
      for(let k=0;k<4;k++){
        await progress('Looking for the face of the scan')
        const turn=k*Math.PI/2,seen=await findHead(shoot(turn,at,radius,upright),false,{small:false})
        if(!seen.error&&(!best||seen.doubt<best.doubt))best={...seen,turn,at,radius,upright}
      }
      if(best)break
    }
    if(!best)throw Error('No face found in the scan. Use a mesh of a whole head with its face.')
    // Centre on the head as the marks show it, then walk around it.
    const {turn,upright,radius,at,uv}=best,range=c=>{const list=Array.from(uv).filter((_,i)=>i%2===c);return [Math.min(...list),Math.max(...list)]}
    const [[x0,x1],[y0,y1]]=[range(0),range(1)],height=2*radius/Math.sin(Math.PI/18)*Math.tan(Math.PI/18)
    const right=upright?new Vector3(Math.cos(turn),0,-Math.sin(turn)):new Vector3(Math.cos(turn),Math.sin(turn),0),up=upright?new Vector3(0,1,0):new Vector3(0,0,1)
    const centre=at.clone().addScaledVector(right,height*(x0+x1)/2).addScaledVector(up,height*(y0+y1)/2),head=.62*height*Math.max(x1-x0,y1-y0)
    const pictures=sides.map(side=>shoot(turn+side*Math.PI/180,centre,head,upright)),ray=new Raycaster()
    const trees=scan.children.map(({geometry})=>new MeshBVH(geometry))
    return {pictures,trees,trace({camera},u,v){
      ray.setFromCamera(new Vector2(2*u,2*v),camera)
      return trees.map(tree=>tree.raycastFirst(ray.ray,2)).filter(Boolean).sort((a,b)=>a.distance-b.distance)[0]?.point
    }}
  }finally{
    renderer?.dispose();renderer?.forceContextLoss()
    scan.traverse(part=>{part.material?.map?.dispose();part.material?.dispose()})
  }
}
