import * as T from 'three'
import {normals} from '../math/mesh.js'

// A private inspection viewport. Do not move the editor camera or
// subtract the lateral motion we want to inspect. Only follow forward Z.
export function balanceView(canvas,{rest,indices}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  const stage=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,24)
  const positions=new T.BufferAttribute(new Float32Array(rest.length),3)
  positions.setUsage(T.DynamicDrawUsage)
  const geometry=new T.BufferGeometry()
  const normal=new T.BufferAttribute(new Float32Array(rest.length),3)
  normal.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',positions)
  geometry.setAttribute('normal',normal)
  geometry.setAttribute('bindPoint',new T.BufferAttribute(rest,3))
  geometry.setIndex(new T.BufferAttribute(indices,1))
  let height=0
  for(let i=1;i<rest.length;i+=3)height=Math.max(height,rest[i])
  const uniform={load:{value:new T.Vector2()},
    activity:{value:false},left:{value:new T.Vector4()},right:{value:new T.Vector4()},
    sizeY:{value:Math.max(.01,height)}}
  const material=new T.ShaderMaterial({
    uniforms:uniform,
    vertexShader:`
      attribute vec3 bindPoint;
      varying vec3 rest;
      varying vec3 normalV;
      void main(){
        rest=bindPoint;
        normalV=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec2 load;
      uniform float sizeY;
      uniform bool activity;
      uniform vec4 left, right;
      varying vec3 rest;
      varying vec3 normalV;
      void main(){
        vec3 n=normalize(normalV);
        float key=dot(n,normalize(vec3(-.46,.78,.48)));
        float rim=pow(1.-clamp(n.z,0.,1.),2.);
        float bounce=clamp(dot(n,normalize(vec3(.62,.34,-.51))),0.,1.);
        float gloss=pow(max(.0,dot(n,normalize(vec3(-.27,.53,.79)))),20.);
        float high=step(0.,rest.x);
        float pressure=mix(load.y,load.x,high);
        vec3 tint=vec3(.19,.89,.75);
        vec3 stone=mix(vec3(.65,.75,.82),vec3(.83,.89,.91),
                       mix(smoothstep(-.12,.12,rest.x),.62,smoothstep(.65,1.09,rest.y)));
        float calf=1.-smoothstep(.08,.50,rest.y);
        float stripe=1.-smoothstep(.006,.008,abs(rest.y-.105));
        vec3 albedo=mix(stone,tint,max(stripe,calf*(.1+.86*pressure)));
        if(activity){
          vec4 a=mix(right,left,high);
          vec3 p=rest/sizeY;
          float thigh=smoothstep(.268,.33,p.y)*(1.-smoothstep(.46,.532,p.y));
          float shin=smoothstep(.07,.167,p.y)*(1.-smoothstep(.226,.287,p.y));
          float back=1.-smoothstep(-.026,.018,p.z);
          float amp=mix(a.x,a.y,back)*thigh+mix(a.w,a.z,back)*shin;
          float mask=(thigh+shin)*(1.-smoothstep(.112,.16,abs(p.x)));
          float value=smoothstep(.0,.78,sqrt(max(.0,amp)));
          vec3 hot=mix(vec3(.09,.82,.70),vec3(1.,.65,.21),smoothstep(.32,.98,value));
          albedo=mix(stone,tint,stripe);
          albedo=mix(albedo,mix(.47*stone,hot,value),.94*mask);
        }
        float sky=.41+.52*key+.16*sqrt(max(0.,key));
        vec3 light=albedo*(.18+.76*max(sky,0.))+
          .096*gloss+.23*bounce*tint+(.13+.21*bounce)*rim;
        gl_FragColor=vec4(light,1.);
      }`
  })
  const shape=new T.Mesh(geometry,material)
  shape.frustumCulled=false
  stage.add(shape)
  const tint=0x4ee5be
  const grid=new T.GridHelper(10,40,0x5c7b87,0x38505e)
  grid.material.transparent=true;grid.material.opacity=.48
  const floor=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshBasicMaterial({color:0x162531}))
  floor.rotation.x=-Math.PI/2;floor.position.y=-.003
  stage.add(floor,grid)
  const shade=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 q;void main(){q=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 q;void main(){gl_FragColor=vec4(.012,.035,.052,.7*exp(-18.*dot(q,q)));}`
  }))
  shade.rotation.x=-Math.PI/2
  const shadow=[shade,shade.clone(),shade.clone()]
  stage.add(...shadow)
  const overlays=new T.Group()
  stage.add(overlays)
  function marker(color,r){
    const m=new T.Mesh(new T.SphereGeometry(r,20,16),
      new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,transparent:true}))
    m.renderOrder=4
    overlays.add(m)
    return m
  }
  function path(color,dashed=false){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(new Float32Array(6),3))
    const Line=dashed?T.LineDashedMaterial:T.LineBasicMaterial
    const mat=new Line({color,opacity:.82,transparent:true,depthTest:false,depthWrite:false})
    if(dashed){mat.dashSize=.035;mat.gapSize=.023}
    const line=new T.Line(g,mat)
    line.frustumCulled=false;line.renderOrder=3
    overlays.add(line)
    return (p,q)=>{
      const pos=g.attributes.position
      pos.setXYZ(0,...p);pos.setXYZ(1,...q);pos.needsUpdate=true
      if(dashed)line.computeLineDistances()
    }
  }
  const com=marker(0xffffff,.022),mass=marker(0xffb448,.029),center=marker(0xffffff,.012)
  const pressure=marker(tint,.019),vertical=path(0xf0fbff,true)
  const arrow=(color,order)=>{
    const a=new T.ArrowHelper(new T.Vector3(0,1,0),new T.Vector3(),.2,color)
    for(const m of [a.line,a.cone]){
      // ArrowHelper shares geometries globally. Only own private clones.
      m.geometry=m.geometry.clone()
      m.material.depthTest=m.material.depthWrite=false;m.material.transparent=true
      m.renderOrder=order
    }
    overlays.add(a)
    return (v,p,size)=>{
      const dir=new T.Vector3().fromArray(v)
      a.visible=dir.length()>1e-6
      if(!a.visible)return
      a.position.fromArray(p);a.setDirection(dir.normalize())
      a.setLength(size,Math.min(.073,size*.35),Math.min(.039,size*.2))
    }
  }
  const impulse=arrow(0xff775f,6),reaction=arrow(tint,2)
  const world=(v,z)=>[v[0],v[1],v[2]-z]
  let previous
  function draw(p,f,{yaw=.79,elevation=.105,height=2.03,marks=true,hit=0,focus=.825}={}){
    const ratio=Math.min(devicePixelRatio||1,2)
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio))
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false)
    const z=f.origin??0
    // Camera changes and overlays do not change the skin. A caller that
    // reuses a buffer can identify each new sample with a unique revision.
    if(f.revision==null||previous!==f.revision){
      previous=f.revision
      positions.array.set(p)
      if(z)for(let j=2;j<p.length;j+=3)positions.array[j]-=z
      normals(positions.array,indices,normal.array)
      positions.needsUpdate=true;normal.needsUpdate=true
    }
    const extent=height/2
    camera.left=-(camera.right=extent*w/h)
    camera.bottom=-(camera.top=extent)
    camera.position.set(-5*Math.sin(yaw),focus+5*elevation,5*Math.cos(yaw))
    camera.lookAt(0,focus,0);camera.updateProjectionMatrix()
    grid.position.z=-(f.travel%.25)
    shadow[2].position.set(f.com[0],.0005,f.com[2]-z)
    shadow[2].scale.set(.81,1.19,1)
    for(let i=0;i<2;i++){
      const a=f.feet[i],s=shadow[i],k=Math.max(.1,1-3*Math.max(0,a.ball[1]-.02))
      s.position.set(a.ankle[0],.001,a.ankle[2]-z+.07)
      s.scale.set(.215*k,.49*k,1)
      uniform.load.value.setComponent(i,Math.min(1,a.force/850))
    }
    uniform.activity.value=!!f.activity
    if(f.activity){
      uniform.left.value.fromArray(f.activity[0])
      uniform.right.value.fromArray(f.activity[1])
    }
    overlays.visible=marks
    const c=world(f.com,z),bottom=[c[0],.005,c[2]]
    com.position.fromArray(c);center.position.fromArray(bottom);vertical(c,bottom)
    mass.visible=!!f.payload
    if(f.payload)mass.position.fromArray(world(f.payload,z))
    pressure.visible=!!f.cop&&f.force[1]>0
    const contact=f.cop?world(f.cop,z):bottom
    pressure.position.fromArray(contact)
    reaction(f.cop?f.force:[0,0,0],contact,Math.hypot(...f.force)*.00038)
    const axis=Array.isArray(hit)?hit:[hit,0,0]
    impulse(axis,c.map((x,i)=>x-.44*axis[i]),.39)
    renderer.render(stage,camera)
  }
  function dispose(){
    const items=new Set()
    stage.traverse(x=>{items.add(x.geometry);items.add(x.material)})
    for(const item of items)item?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return {draw,dispose}
}
