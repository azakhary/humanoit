// Photo-based finite dome or polygonal room, not a reconstructed 3D environment.
// The screen-space pass uses world rays so crop near/far planes cannot cut it.
import {roomRay,roomNodeLimit,worldRoom,roomAnchorRotation,roomRotationDelta,roomCornerHeight,roomGeometry,roomWallTriangleLimit} from './room-geometry.js'
import {Euler,Matrix3,Matrix4,Mesh,PlaneGeometry,ShaderMaterial,Vector2,Vector3,Vector4,MathUtils,DataTexture,RGBAFormat,FloatType,Scene,Camera,HalfFloatType,LinearFilter,WebGLRenderTarget,EquirectangularReflectionMapping,LinearSRGBColorSpace,PMREMGenerator} from 'three'

// Three's equirectangular/PMREM background and IBL use negated Euler angles
// in the same order, not a generic inverse of the forward Euler matrix.
export function panoramaOrientation(settings={},sign=1){
  const angle=n=>sign*MathUtils.degToRad(n??0)
  const delta=roomRotationDelta(settings)
  if(!delta)return new Euler(angle(settings.pitch),angle(settings.rotation),angle(settings.roll),'YXZ')
  // Apply yaw in world space, after the camera's pitch/roll was calibrated.
  // Changing the heading must never change the direction of world up in
  // the original photo. Decompose the effective sampling matrix because
  // Three's background/IBL interfaces accept Euler angles.
  const anchor=new Euler(-MathUtils.degToRad(settings.pitch??0),-MathUtils.degToRad(roomAnchorRotation(settings)),
    -MathUtils.degToRad(settings.roll??0),'YXZ')
  const matrix=new Matrix4().makeRotationFromEuler(anchor).multiply(new Matrix4().makeRotationY(-delta))
  // Avoid Three's early gimbal-lock threshold for a nearly vertical camera.
  const m=matrix.elements,cosPitch=Math.hypot(m[1],m[5])
  const pitch=Math.atan2(-m[9],cosPitch)
  const yaw=cosPitch>1e-12?Math.atan2(m[8],m[10]):Math.atan2(-m[2],m[0])
  const roll=cosPitch>1e-12?Math.atan2(m[1],m[5]):0
  return new Euler(-sign*pitch,-sign*yaw,-sign*roll,'YXZ')
}
export function panoramaSampleMatrix(settings){
  return new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromEuler(panoramaOrientation(settings,-1)))
}
// World-space capture center is the inverse of the offset used by the
// backdrop shader. A light on the photographed dome must use this very
// same center, not remain fixed at the character's origin.
export function groundedCaptureOrigin({cameraHeightMeters:height=1.55,groundOffsetMeters:ground=0,placementXMeters=0,placementYMeters=0}){
  return new Vector3(-placementXMeters,height+ground,-placementYMeters)
}
export function groundedLightPosition(direction,settings,room=settings.projection==='room'?worldRoom(settings):null,geometry){
  const d=new Vector3(...direction).normalize()
  const hit=room&&roomRay([0,0,0],d.toArray(),room,settings.cameraHeightMeters,geometry)
  return groundedCaptureOrigin(settings).addScaledVector(d,hit?hit.distance:settings.radiusMeters??8)
}
export function projectGroundRay(origin,direction,settings){
  const {cameraHeightMeters:height,radiusMeters:radius,groundOffsetMeters:ground,placementXMeters=0,placementYMeters=0}=settings
  const d=new Vector3(...direction).normalize(),p=new Vector3(...origin).sub(groundedCaptureOrigin({cameraHeightMeters:height,groundOffsetMeters:ground,placementXMeters,placementYMeters}))
  if(settings.projection==='room'){
    const hit=roomRay(p.toArray(),d.toArray(),worldRoom(settings),height)
    return hit?new Vector3(...hit.point).normalize():d
  }
  if(origin[1]<ground)return d
  const b=p.dot(d),disc=b*b-p.lengthSq()+radius*radius
  if(disc<0)return d
  const exit=-b+Math.sqrt(disc),entry=Math.max(0,-b-Math.sqrt(disc))
  if(exit<=0)return d
  const floor=d.y<-.000001?(ground-origin[1])/d.y:Infinity
  return p.addScaledVector(d,floor>=entry&&floor<exit?floor:exit).normalize()
}

const vertexShader=`
  varying vec2 screen;
  void main(){screen=position.xy;gl_Position=vec4(position.xy,1.,1.);}
`
const roofPackCount=Math.ceil((roomNodeLimit-2)/4)
const fragmentShader=`
  varying vec2 screen;
  uniform mat4 invProjection,cameraWorld;
  uniform bool orthoProjection;
  uniform sampler2D panorama,shadowMap;
  uniform bool castShadow;
  uniform vec2 shadowLower,shadowSpan;
  uniform float shadowStrength;
  uniform highp sampler2D surfaceDepth,surfaceInfo;
  uniform int surfaceCount;
  uniform float surfaceGrid,surfaceTile,surfaceAmbient;
  uniform vec3 localOrigin;
  uniform vec2 localPixel;
  uniform float height,radius,ground,brightness,nearPlane;
  uniform vec2 placement;
  uniform mat3 panoramaRotation;
  uniform int roomCount;
  uniform bool roomCeilingEnabled;
  uniform float roomHeight;
  uniform vec2 roomFloor[${roomNodeLimit}];
  uniform vec3 roomCeiling[${roomNodeLimit}];
  uniform int roomRoofCount,roomCeilingCount,roomWallCount;
  uniform highp sampler2D roomWallTexture;
  // Four packed 15-bit triangle indices per vector (32 vertices max).
  uniform ivec4 roomRoofTriangles[${roofPackCount}];
  uniform int debugCount;
  uniform vec4 debugLights[64];
  uniform float debugSpread[64];
  const float PI=3.141592653589793;
  vec3 unproject(float z){
    vec4 p=invProjection*vec4(screen,z,1.);
    return (cameraWorld*vec4(p.xyz/p.w,1.)).xyz;
  }
  float triangleHit(vec3 p,vec3 d,vec3 a,vec3 b,vec3 c){
    vec3 e=b-a,f=c-a,h=cross(d,f);
    float det=dot(e,h);
    if(abs(det)<.0000001)return 1e20;
    vec3 s=p-a,q=cross(s,e);
    float u=dot(s,h)/det,v=dot(d,q)/det,t=dot(f,q)/det;
    return u>=-.0000001&&v>=-.0000001&&u+v<=1.0000001&&t>.000001?t:1e20;
  }
  vec3 roofVertex(int i){return roomCeiling[i]-vec3(0.,height,0.);}
  void considerFace(vec3 p,vec3 d,vec3 a,vec3 b,vec3 c,inout float t,inout vec3 normal){
    float k=triangleHit(p,d,a,b,c);
    if(k<t){t=k;normal=normalize(cross(b-a,c-a));if(dot(normal,d)>0.)normal=-normal;}
  }
  vec3 roomProjected(vec3 p,vec3 d,out bool hitGround,out vec2 hitXZ,out float distance,out vec3 normal){
    normal=vec3(0.);
    hitXZ=vec2(0.);
    float fy=-height,cy=roomHeight-height;
    float ft=1e20,ct=1e20,t=1e20;
    if(abs(d.y)>.0000001){ft=(fy-p.y)/d.y;if(roomRoofCount==0)ct=(cy-p.y)/d.y;}
    vec2 fpoint=p.xz+ft*d.xz,cpoint=p.xz+ct*d.xz;
    bool insideFloor=false,insideCeiling=false;
    for(int i=0;i<${roomNodeLimit};i++){
      if(i>=roomCount)break;
      int j=i+1;
      if(j==roomCount)j=0;
      vec2 a=roomFloor[i],b=roomFloor[j];
      if((a.y>fpoint.y)!=(b.y>fpoint.y)){
        if(fpoint.x<(b.x-a.x)*(fpoint.y-a.y)/(b.y-a.y)+a.x)insideFloor=!insideFloor;
      }
      if(roomWallCount==0){
        vec3 va=vec3(a.x,fy,a.y),vb=vec3(b.x,fy,b.y),vc=roofVertex(j),ve=roofVertex(i);
        considerFace(p,d,va,vb,vc,t,normal);considerFace(p,d,va,vc,ve,t,normal);
      }
    }
    for(int i=0;i<${roomWallTriangleLimit};i++){
      if(i>=roomWallCount)break;
      int at=i*3;
      vec3 a=texelFetch(roomWallTexture,ivec2(at,0),0).xyz-vec3(0.,height,0.);
      vec3 b=texelFetch(roomWallTexture,ivec2(at+1,0),0).xyz-vec3(0.,height,0.);
      vec3 c=texelFetch(roomWallTexture,ivec2(at+2,0),0).xyz-vec3(0.,height,0.);
      considerFace(p,d,a,b,c,t,normal);
    }
    if(roomCeilingEnabled){
      if(roomRoofCount==0){
        for(int i=0;i<${roomNodeLimit};i++){
          if(i>=roomCeilingCount)break;
          int j=i+1;if(j==roomCeilingCount)j=0;
          vec2 e=roomCeiling[i].xz,c=roomCeiling[j].xz;
          if((e.y>cpoint.y)!=(c.y>cpoint.y)&&cpoint.x<(c.x-e.x)*(cpoint.y-e.y)/(c.y-e.y)+e.x)insideCeiling=!insideCeiling;
        }
        if(insideCeiling&&ct>.000001&&ct<t){t=ct;normal=vec3(0.,-1.,0.);}
      }else for(int i=0;i<${roomNodeLimit-2};i++){
        if(i>=roomRoofCount)break;
        int indices=roomRoofTriangles[i/4][i%4];
        considerFace(p,d,roofVertex(indices&31),roofVertex((indices>>5)&31),roofVertex((indices>>10)&31),t,normal);
      }
    }
    hitGround=insideFloor&&ft>.000001&&ft<1e19&&ft<=t+.000001;
    if(hitGround){t=ft;hitXZ=fpoint-placement;normal=vec3(0.,1.,0.);}
    distance=t;
    return t<1e19?normalize(p+t*d):d;
  }
  vec3 projected(vec3 origin,vec3 d,out bool hitGround,out vec2 hitXZ,out float distance,out vec3 normal){
    hitGround=false;hitXZ=vec2(0.);distance=1e20;normal=vec3(0.);
    vec3 p=origin+vec3(placement.x,-height-ground,placement.y);
    if(roomCount>0)return roomProjected(p,d,hitGround,hitXZ,distance,normal);
    if(origin.y<ground)return d;
    float b=dot(p,d),disc=b*b-dot(p,p)+radius*radius;
    if(disc<0.)return d;
    float root=sqrt(disc),t=-b+root,entry=max(0.,-b-root);
    if(t<=0.)return d;
    if(d.y<-.000001){
      float f=(ground-origin.y)/d.y;
      if(f>=entry&&f<t){t=f;hitGround=true;hitXZ=(origin+f*d).xz;}
    }
    return normalize(p+t*d);
  }
  vec3 samplePano(vec3 d){
    d=normalize(d);
    d=panoramaRotation*d;
    vec2 uv=vec2(fract(.5+atan(d.z,d.x)/(2.*PI)),.5+asin(clamp(d.y,-1.,1.))/PI);
    return texture2D(panorama,uv).rgb;
  }
  // Depth comparison is in each light's own projection. Clamp PCF taps
  // to its tile, so unrelated lights cannot bleed into neighboring masks.
  float surfaceOcclusion(vec3 receiver,vec3 normal){
    float blocked=0.,total=surfaceAmbient*.25;
    for(int i=0;i<64;i++){
      if(i>=surfaceCount)break;
      vec4 source=texelFetch(surfaceInfo,ivec2(4,i),0);
      vec4 light=texelFetch(surfaceInfo,ivec2(5,i),0);
      vec4 params=texelFetch(surfaceInfo,ivec2(6,i),0);
      vec3 toward=source.w>.5?normalize(source.xyz-receiver):light.xyz;
      float w=light.w*max(0.,dot(normal,toward));
      total+=w;
      if(w<=0.000001||params.y<.5)continue;
      mat4 lightMatrix=mat4(texelFetch(surfaceInfo,ivec2(0,i),0),texelFetch(surfaceInfo,ivec2(1,i),0),
        texelFetch(surfaceInfo,ivec2(2,i),0),texelFetch(surfaceInfo,ivec2(3,i),0));
      vec4 clip=lightMatrix*vec4(receiver,1.);
      if(clip.w<=0.)continue;
      vec3 ndc=clip.xyz/clip.w*.5+.5;
      if(ndc.z<=0.||ndc.z>=1.)continue;
      vec2 uv=ndc.xy*surfaceTile;
      float blur=params.x;
      if(any(lessThan(uv,vec2(-blur)))||any(greaterThan(uv,vec2(surfaceTile+blur))))continue;
      vec2 tile=vec2(mod(float(i),surfaceGrid),floor(float(i)/surfaceGrid))*surfaceTile;
      float occluded=0.;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        if(blur<.001&&(x!=0||y!=0))continue;
        vec2 pixel=uv+vec2(float(x),float(y))*blur;
        if(any(lessThan(pixel,vec2(0.)))||any(greaterThanEqual(pixel,vec2(surfaceTile))))continue;
        float nearest=texture2D(surfaceDepth,(tile+clamp(pixel,vec2(.5),vec2(surfaceTile-.5)))/(surfaceTile*surfaceGrid)).r;
        occluded+=step(nearest+.00003,ndc.z);
      }
      blocked+=w*occluded/(blur<.001?1.:9.);
    }
    return total>1e-8?clamp(blocked/total,0.,1.):0.;
  }
  void main(){
    #ifdef LOCAL_ENVIRONMENT
    // Radiance reprojected from a fixed character-space anchor, in the
    // same world orientation as the backdrop (no display tone mapping).
    vec3 radiance=vec3(0.);
    // Stratified pixel quadrature reduces sparkle/dropout from small bright
    // windows and helps preserve the HDR energy during the warp.
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
      vec2 uv=screen+(vec2(float(x),float(y))-.5)*localPixel;
      float lon=uv.x*PI,lat=uv.y*PI*.5;
      vec3 d=vec3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon));
      bool floorHit;vec2 floorXZ;float distance;vec3 normal;
      vec3 ray=projected(localOrigin,d,floorHit,floorXZ,distance,normal);
      radiance+=samplePano(ray)*.25;
    }
    gl_FragColor=vec4(radiance,1.);
    #else
    vec3 nearPoint=unproject(-1.),midPoint=unproject(0.);
    vec3 d=normalize(midPoint-nearPoint);
    vec3 origin=orthoProjection?nearPoint-d*nearPlane:cameraWorld[3].xyz;
    if(!orthoProjection)d=normalize(midPoint-origin);
    bool hitGround;vec2 hitXZ;float distance;vec3 normal;
    vec3 ray=projected(origin,d,hitGround,hitXZ,distance,normal);
    vec3 col=samplePano(ray);
    if(castShadow&&hitGround){
      vec2 v=(hitXZ-shadowLower)/shadowSpan;
      if(all(greaterThanEqual(v,vec2(0.)))&&all(lessThanEqual(v,vec2(1.)))){
        // Composite before display tone mapping, preserving the photograph's
        // texture and untouched distant panorama.
        col*=1.-shadowStrength*clamp(texture2D(shadowMap,v).r,0.,1.);
      }
    }
    if(surfaceCount>0&&!hitGround&&distance<1e19)col*=1.-shadowStrength*surfaceOcclusion(origin+d*distance,normal);
    gl_FragColor=vec4(col*brightness,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Diagnostic marks use the same pre-rotation ray as the photo, so
    // calibration and camera movement do not detach them from the source.
    for(int i=0;i<64;i++){
      if(i>=debugCount)break;
      float angle=acos(clamp(dot(ray,debugLights[i].xyz),-1.,1.));
      float r=.012+.05*sqrt(debugLights[i].w);
      float spread=max(r,debugSpread[i]);
      if(angle<r+.004 || abs(angle-spread)<.006){
        gl_FragColor.rgb=vec3(.04,.04,.04);
        if(angle<r || abs(angle-spread)<.003)
          gl_FragColor.rgb=vec3(1.,.82,.13);
      }
    }
    #endif
  }
`

const grounds=new WeakMap()
export function groundedProjection(scene){
  let diagnostics=false,sourceCount=0,uploadedGeometry=null
  const wallData=new Float32Array(roomWallTriangleLimit*3*4)
  const wallTexture=new DataTexture(wallData,roomWallTriangleLimit*3,1,RGBAFormat,FloatType)
  wallTexture.needsUpdate=true
  const uniforms={roomCount:{value:0},roomCeilingEnabled:{value:false},roomHeight:{value:3.5},roomFloor:{value:Array.from({length:roomNodeLimit},()=>new Vector2())},roomCeiling:{value:Array.from({length:roomNodeLimit},()=>new Vector3())},roomRoofCount:{value:0},roomCeilingCount:{value:0},roomWallCount:{value:0},roomWallTexture:{value:wallTexture},roomRoofTriangles:{value:new Int32Array(roofPackCount*4)},debugCount:{value:0},debugLights:{value:Array.from({length:64},()=>new Vector4())},debugSpread:{value:new Float32Array(64)},invProjection:{value:new Matrix4()},cameraWorld:{value:new Matrix4()},orthoProjection:{value:false},nearPlane:{value:.01},
    panorama:{value:null},shadowMap:{value:null},castShadow:{value:false},shadowLower:{value:new Vector2()},
    shadowSpan:{value:new Vector2(1,1)},shadowStrength:{value:0},surfaceDepth:{value:null},surfaceInfo:{value:null},surfaceCount:{value:0},surfaceGrid:{value:1},surfaceTile:{value:1},surfaceAmbient:{value:1},localOrigin:{value:new Vector3()},localPixel:{value:new Vector2()},height:{value:1.55},radius:{value:8},ground:{value:0},placement:{value:new Vector2()},panoramaRotation:{value:new Matrix3()},brightness:{value:1}}
  const material=new ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false})
  const mesh=new Mesh(new PlaneGeometry(2,2),material)
  mesh.name='Grounded panorama';mesh.frustumCulled=false;mesh.renderOrder=-1000000;mesh.visible=false
  // Exclude the photographic backdrop from geometric bounding-box queries.
  mesh.userData.sceneBackground=true
  mesh.onBeforeRender=(_renderer,_scene,camera)=>{
    uniforms.invProjection.value.copy(camera.projectionMatrixInverse)
    uniforms.cameraWorld.value.copy(camera.matrixWorld)
    uniforms.orthoProjection.value=!!camera.isOrthographicCamera
    uniforms.nearPlane.value=camera.near
    uniforms.debugCount.value=diagnostics&&camera.userData.studioViewport===true?sourceCount:0
  }
  let localScene,localMesh,localCamera,pmrem
  scene.add(mesh);grounds.set(scene,mesh)
  return {
    setLightSources(samples,show){
      diagnostics=!!show;sourceCount=Math.min(64,samples.length)
      for(let i=0;i<sourceCount;i++){
        const {direction,weight,surfaceWeight,spread}=samples[i]
        uniforms.debugLights.value[i].set(...direction,surfaceWeight??weight)
        uniforms.debugSpread.value[i]=spread
      }
    },
    setShadow(result){
      uniforms.castShadow.value=!!result
      uniforms.shadowMap.value=result?.texture??null
      const walls=result?.walls
      uniforms.surfaceCount.value=walls?.count??0
      uniforms.surfaceDepth.value=walls?.texture??null
      uniforms.surfaceInfo.value=walls?.info??null
      if(walls){
        uniforms.surfaceGrid.value=walls.grid;uniforms.surfaceTile.value=walls.tile;uniforms.surfaceAmbient.value=walls.ambient
      }
      if(result){
        uniforms.shadowLower.value.copy(result.lower)
        uniforms.shadowSpan.value.copy(result.span)
        uniforms.shadowStrength.value=result.strength
      }
    },
    localEnvironment(renderer,origin,width){
      if(!localScene){
        localScene=new Scene();localCamera=new Camera()
        localMesh=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({uniforms,vertexShader,fragmentShader,
          defines:{LOCAL_ENVIRONMENT:1},depthTest:false,depthWrite:false,toneMapped:false}))
        localMesh.frustumCulled=false;localScene.add(localMesh)
        pmrem=new PMREMGenerator(renderer)
      }
      const target=new WebGLRenderTarget(width,width/2,{type:HalfFloatType,depthBuffer:false,
        minFilter:LinearFilter,magFilter:LinearFilter,generateMipmaps:false})
      target.texture.mapping=EquirectangularReflectionMapping;target.texture.colorSpace=LinearSRGBColorSpace
      uniforms.localOrigin.value.fromArray(origin);uniforms.localPixel.value.set(1/width,2/width)
      const before=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
      const auto=renderer.autoClear,shadows=renderer.shadowMap.enabled
      try{
        renderer.autoClear=true;renderer.shadowMap.enabled=false
        renderer.setRenderTarget(target);renderer.render(localScene,localCamera)
        return pmrem.fromEquirectangular(target.texture)
      }finally{
        renderer.setRenderTarget(before,face,level);renderer.autoClear=auto;renderer.shadowMap.enabled=shadows
        target.dispose()
      }
    },
    apply(texture,settings,room=settings?.projection==='room'?worldRoom(settings):null,prepared){
      mesh.visible=!!texture
      uniforms.panorama.value=texture
      if(!texture)return
      uniforms.roomCount.value=room?.floor.length??0
      uniforms.roomRoofCount.value=0;uniforms.roomWallCount.value=0;uniforms.roomCeilingCount.value=0
      if(room){
        uniforms.roomHeight.value=room.ceilingHeightMeters
        uniforms.roomCeilingEnabled.value=room.ceilingEnabled
        const top=room.ceilingEnabled?room.ceiling:room.floor
        room.floor.forEach((p,i)=>uniforms.roomFloor.value[i].set(...p))
        top.forEach((p,i)=>uniforms.roomCeiling.value[i].set(p[0],room.ceilingEnabled?roomCornerHeight(room,i):room.ceilingHeightMeters,p[1]))
        uniforms.roomCeilingCount.value=top.length
        if(room.ceilingEnabled){
          const geometry=prepared??roomGeometry(room)
          uniforms.roomRoofCount.value=geometry.roof.length
          geometry.roof.forEach(([a,b,c],i)=>{uniforms.roomRoofTriangles.value[i]=a|(b<<5)|(c<<10)})
          // Legacy and simple quadrilateral walls retain the fast uniform
          // path. Independent topologies use the prebuilt face triangles.
          if(room.floorParams||room.floor.length!==room.ceiling.length||geometry.walls.some(({vertices,wallIndex},i)=>{
            const a=room.floor[wallIndex],b=room.floor[(wallIndex+1)%room.floor.length]
            const ai=[a[0],0,a[1]],bi=[b[0],0,b[1]]
            return i%2===0?vertices[0].some((v,j)=>v!==ai[j])||vertices[1].some((v,j)=>v!==bi[j]):vertices[0].some((v,j)=>v!==ai[j])
          })){
            uniforms.roomWallCount.value=geometry.walls.length
            if(uploadedGeometry!==geometry){
              geometry.walls.forEach(({vertices},i)=>vertices.forEach((p,j)=>wallData.set([...p,1],(i*3+j)*4)))
              wallTexture.needsUpdate=true;uploadedGeometry=geometry
            }
          }
        }
      }
      uniforms.height.value=settings.cameraHeightMeters
      uniforms.radius.value=settings.radiusMeters
      uniforms.ground.value=settings.groundOffsetMeters
      uniforms.placement.value.set(settings.placementXMeters??0,settings.placementYMeters??0)
      uniforms.panoramaRotation.value.copy(panoramaSampleMatrix(settings))
      uniforms.brightness.value=settings.brightness/100
    },
    dispose(){grounds.delete(scene);mesh.removeFromParent();mesh.geometry.dispose();wallTexture.dispose();material.dispose();localMesh?.geometry.dispose();localMesh?.material.dispose();pmrem?.dispose()}
  }
}
export function hasSceneBackground(scene){return !!(scene?.background||grounds.get(scene)?.visible)}
export function suspendSceneBackground(scene){
  if(!scene)return ()=>{}
  const mesh=grounds.get(scene),visible=mesh?.visible,background=scene.background
  scene.background=null
  if(mesh)mesh.visible=false
  return ()=>{scene.background=background;if(mesh)mesh.visible=visible}
}
