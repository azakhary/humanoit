import * as T from 'three'
import {h,div,span,row,select,toggle,button,info} from './ui.js'

export const lightingDefaults=()=>({dark:false,world:true,background:'#080b15',darkGrid:false,spot:false,spotColor:'#fff2df',power:70,angle:42,range:7,penumbra:75,x:0,y:2.55,z:-.45,aimX:0,aimY:1.1,aimZ:-2,glow:false,glowColor:'#8b4dff',glowStrength:65,rgb:false,rgbSpeed:20})
export function lightingHue(time,speed){return ((time/1000*speed/360)%1+1)%1}

// Session-only preview: no authored light rig or project settings are edited.
export function playLighting(){
  const settings=lightingDefaults(),group=new T.Group(),saved=new Map()
  group.name='Play mirror lighting';group.visible=false
  const spot=new T.SpotLight(0xffffff,0,7,Math.PI/4,.75,2),accent=new T.PointLight(0x8b4dff,0,5,2)
  spot.castShadow=false;spot.target.position.set(0,1.1,-2);group.add(spot,spot.target,accent)
  accent.position.set(0,1.15,-.38)
  const neon=new T.MeshBasicMaterial({color:0x8b4dff,toneMapped:false})
  const bars=new T.Group();group.add(bars)
  function bar(x,y,w,h){const m=new T.Mesh(new T.BoxGeometry(w,h,.012),neon);m.position.set(x,y,-.025);bars.add(m)}
  bar(-.69,1.12,.025,2.16);bar(.69,1.12,.025,2.16);bar(0,.045,1.38,.025);bar(0,2.195,1.38,.025)
  // Local additive gradient, not a full-screen bloom pass. The center is clear.
  const haloMaterial=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,toneMapped:false,
    uniforms:{tint:{value:new T.Color(settings.glowColor)},strength:{value:0}},
    vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 st;uniform vec3 tint;uniform float strength;
      void main(){vec2 p=abs(st-.5)*2.;float d=max(p.x/.72,p.y/.84);
      float a=smoothstep(.88,1.,d)*(1.-smoothstep(1.,1.17,d));
      gl_FragColor=vec4(tint,a*strength);}`})
  const halo=new T.Mesh(new T.PlaneGeometry(1.92,2.60),haloMaterial);halo.position.set(0,1.12,-.03);group.add(halo)
  let stage=null,background=null,environmentIntensity=null,floorVisible=null
  function mount(frame){if(group.parent!==frame)frame.add(group)}
  function attach(next){if(stage===next)return;detach();stage=next}
  function restoreWorld(){for(const [light,visible] of saved)light.visible=visible;saved.clear()}
  function restoreDark(){if(!stage||!background)return;stage.scene.background=background.value;if(environmentIntensity!==null)stage.scene.environmentIntensity=environmentIntensity;if(stage.floor?.floor&&floorVisible!==null)stage.floor.floor.visible=floorVisible;background=null;environmentIntensity=null;floorVisible=null}
  function detach(){if(stage){restoreWorld();restoreDark();stage=null}group.visible=false}
  function apply(now,mirrorVisible){
    if(!stage)return
    const {scene}=stage,s=settings
    group.visible=mirrorVisible&&(s.spot||s.glow)
    spot.visible=s.spot;spot.color.set(s.spotColor);spot.intensity=s.power;spot.angle=s.angle*Math.PI/180;spot.distance=s.range;spot.penumbra=s.penumbra*.01
    spot.position.set(s.x,s.y,s.z);spot.target.position.set(s.aimX,s.aimY,s.aimZ)
    const color=new T.Color(s.glowColor);if(s.rgb)color.setHSL(lightingHue(now,s.rgbSpeed),1,.55)
    accent.visible=s.glow;accent.color.copy(color);accent.intensity=s.glowStrength*.12;neon.color.copy(color).multiplyScalar(.3+s.glowStrength*.014)
    bars.visible=halo.visible=s.glow&&s.glowStrength>0;haloMaterial.uniforms.tint.value.copy(color);haloMaterial.uniforms.strength.value=s.glowStrength*.008
    if(s.dark||!s.world){
      // Keep the preview fixtures independent from the authored rig. Include
      // other scene lights, e.g. embedded lights in imported GLBs.
      scene.traverse(o=>{if(o.isLight&&o!==spot&&o!==accent){if(!saved.has(o))saved.set(o,o.visible);o.visible=false}})
    }else restoreWorld()
    if(s.dark){
      if(!background){background={value:scene.background};environmentIntensity=scene.environmentIntensity??null;floorVisible=stage.floor?.floor?.visible??null}
      scene.background=new T.Color(s.background);if(environmentIntensity!==null)scene.environmentIntensity=0
      if(stage.floor?.floor)stage.floor.floor.visible=false
    }else restoreDark()
  }
  function panel(changed){
    const p=div('stack'),s=settings
    const redraw=()=>{changed()}
    function check(k,label){return toggle(label,s[k],v=>{s[k]=v;redraw()})}
    function color(k,label){const input=h('input');input.type='color';input.value=s[k];input.setAttribute('aria-label',label);input.onchange=()=>{s[k]=input.value;redraw()};return row(label,input)}
    function range(k,label,min,max,step=1){const input=h('input','track'),value=span('hint',String(s[k]));input.type='range';input.min=min;input.max=max;input.step=step;input.value=s[k];input.setAttribute('aria-label',label);input.oninput=()=>{value.textContent=input.value};input.onchange=()=>{s[k]=Number(input.value);redraw()};return row(label,div('stack',input,value))}
    const preset=select('Lighting preset',[['custom','Custom'],['studio','Studio'],['neon','Neon purple'],['rgb','RGB party'],['warm','Warm spotlight'],['blackout','Blackout']],'custom',v=>{
      if(v==='custom')return;Object.assign(s,lightingDefaults());
      if(v==='neon')Object.assign(s,{dark:true,spot:true,glow:true,spotColor:'#b6a2ff',glowColor:'#8b4dff'})
      if(v==='rgb')Object.assign(s,{dark:true,spot:true,glow:true,rgb:true,spotColor:'#e2f4ff'})
      if(v==='warm')Object.assign(s,{dark:true,spot:true,spotColor:'#ffc48b'})
      if(v==='blackout')Object.assign(s,{dark:true,background:'#000000'})
      rebuild();redraw()
    })
    const controls=div('stack')
    function rebuild(){controls.replaceChildren(check('dark','Dark room — turn off world lights'),check('world','World / studio lights (when not dark)'),color('background','Dark room background'),check('darkGrid','Show grid in dark room'),h('h3','','Mirror spotlight'),check('spot','Enable spotlight'),color('spotColor','Spotlight color'),range('power','Intensity (cd)',0,250),range('angle','Cone angle (°)',10,80),range('range','Light range (m)',1,15,.5),range('penumbra','Soft edge (%)',0,100),range('x','Position X (m)',-3,3,.1),range('y','Height (m)',.2,4,.05),range('z','Position Z (relative to mirror)',-4,1,.1),range('aimX','Aim X (m)',-3,3,.1),range('aimY','Aim height (m)',0,3,.1),range('aimZ','Aim Z (relative to mirror)',-5,0,.1),h('h3','','Mirror neon glow'),check('glow','Enable neon frame + colored light'),color('glowColor','Neon color'),range('glowStrength','Glow intensity (%)',0,100),check('rgb','Cycle RGB colors while playing'),range('rgbSpeed','RGB speed (°/s)',5,120,5))}
    rebuild();p.append(h('h3','','Play lighting'),preset,controls,button('Reset play lighting',()=>{Object.assign(s,lightingDefaults());preset.querySelector('select').value='custom';rebuild();redraw()},'RotateCcw','secondary fill'),info('Preview only. Dark room suppresses the authored light rig; mirror lighting is independent. Glow is a local halo, not full-screen bloom. RGB cycles during playback. Use Studio shading for the most consistent light response. Stop restores the original scene.'))
    return p
  }
  return {settings,group,mount,attach,detach,apply,panel}
}
