import * as T from 'three'
import {createHand} from './hand.js'
import {complexion} from './profile.js'

export async function createViewer(canvas){
  const world=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,4)
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  const rig=new T.Group(),spin=new T.Group()
  world.add(spin);spin.add(rig)
  const skin=new T.MeshStandardMaterial({color:0xb57760,vertexColors:true,roughness:.72})
  const {mesh:hand,joints}=createHand(skin)
  rig.add(hand)
  const tint=complexion(skin)
  function cuff(profile,color,metalness=0){
    const shape=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),64)
    const material=new T.MeshStandardMaterial({color,metalness,roughness:.59})
    const mesh=new T.Mesh(shape,material)
    mesh.scale.z=.81
    rig.add(mesh)
  }
  cuff([[.039,-.14],[.036,-.06],[.035,-.039],[.029,-.038],[.027,-.055]],0xeee4d4)
  cuff([[.058,-.36],[.048,-.15],[.041,-.063],[.036,-.062],[.034,-.074]],0x232d42)
  cuff([[.036,-.045],[.036,-.043]],0xb38e5e,.76)
  const fill=new T.HemisphereLight(0xfff7ee,0x643126,1)
  const key=new T.DirectionalLight(0xffe9d5,2.4),rim=new T.DirectionalLight(0xfad1a3,2)
  key.position.set(-3,5,4);rim.position.set(4,1,-3)
  world.add(fill,key,rim)
  camera.position.z=1
  rig.position.y=-.052
  return (preset,pose,yaw,pitch)=>{
    const {width,height}=canvas.getBoundingClientRect()
    if(!width||!height)return
    const dpr=renderer.getPixelRatio()
    if(canvas.width!==Math.floor(width*dpr)||canvas.height!==Math.floor(height*dpr))renderer.setSize(width,height,false)
    const extent=Math.max(.155,.12*height/width)
    camera.top=extent;camera.bottom=-extent;camera.right=extent*width/height;camera.left=-camera.right
    camera.updateProjectionMatrix()
    tint(preset.right.detail)
    spin.rotation.set(.12+pitch,yaw,-.58,'ZXY')
    const digits=preset.right.digits
    const angle=id=>T.MathUtils.degToRad(digits[id]??0)
    for(const [id,[base,middle,tip]] of Object.entries(joints)){
      const [flex,bend,curl]=id==='thumb'?['Base','Mcp','Ip']:['Mcp','Pip','Dip']
      base.rotation.set(-angle(id+flex),0,angle(id+'Spread'),'ZXY')
      middle.rotation.x=-angle(id+bend)
      tip.rotation.x=-angle(id+curl)
    }
    renderer.render(world,camera)
  }
}
