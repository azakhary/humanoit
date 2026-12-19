import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {moods,solidBackdrop} from '../studio/rig-light.js'
import {playLighting} from './play-lighting.js'
import {readLocalGLB} from '../wardrobe/import.js'
import {h,div,span,row,select,toggle,button,info} from './ui.js'

// Session-only scene props. No imported bytes enter projects or the asset catalog.
export function playEnvironment(ctx){
  const root=new T.Group(),items=[],lighting=playLighting()
  root.name='Character Creator preview environment'
  const settings={size:20,grid:true,mirror:true,resolution:256,hz:10,collision:true,table:true,chair:true,floor:'#4c5359'}
  let stage=null,ground=null,grid=null,mirror=null,mirrorDraw=null,last=0,warning='',busy=false
  let table,chair,frame,selected=null,serial=0,staticBoxes=[],statusNode=null,mirrorBounds=null
  const wood=new T.MeshStandardMaterial({color:0x79583e,roughness:.72}),metal=new T.MeshStandardMaterial({color:0x343a40,roughness:.5}),seatMat=new T.MeshStandardMaterial({color:0x485f64,roughness:.8})
  function box(parent,x,y,z,w,d,depth,mat){const m=new T.Mesh(new T.BoxGeometry(w,d,depth),mat);m.position.set(x,y,z);parent.add(m);return m}
  function bounds(node){node.updateWorldMatrix(true,true);const b=new T.Box3().setFromObject(node);if(b.isEmpty()||![...b.min.toArray(),...b.max.toArray()].every(Number.isFinite))return null;return {minX:b.min.x,maxX:b.max.x,minY:b.min.y,maxY:b.max.y,minZ:b.min.z,maxZ:b.max.z}}
  function record(name,node,collision=true){const item={id:++serial,name,node,collision,box:bounds(node)};items.push(item);return item}
  function furniture(){
    table=new T.Group();table.position.set(2.5,0,2.5);root.add(table)
    box(table,0,.75,0,1.3,.09,.75,wood)
    for(const x of [-.55,.55])for(const z of [-.28,.28])box(table,x,.35,z,.075,.7,.075,metal)
    chair=new T.Group();chair.position.set(2.5,0,1.35);root.add(chair)
    box(chair,0,.46,0,.46,.08,.46,seatMat)
    box(chair,0,.71,-.21,.46,.42,.07,seatMat)
    for(const x of [-.18,.18])for(const z of [-.18,.18])box(chair,x,.22,z,.05,.44,.05,metal)
    frame=new T.Group();frame.position.set(0,0,3.5);root.add(frame)
    box(frame,0,1.12,.035,1.42,2.24,.07,metal)
    box(frame,0,.045,.12,1.5,.09,.48,metal)
    rebuildMirror();lighting.mount(frame)
  }
  function rebuildMirror(){
    if(mirror){mirror.removeFromParent();mirror.dispose();mirror.geometry.dispose();mirror=null}
    // Reflector's standard pass is invoked once BEFORE the main viewport draw,
    // not recursively inside the editor's material/postprocessing pipeline.
    mirror=new Reflector(new T.PlaneGeometry(1.32,2.12),{textureWidth:settings.resolution,textureHeight:settings.resolution,color:0xffffff,clipBias:.003,multisample:0})
    mirror.position.set(0,1.12,-.006);mirror.rotation.y=Math.PI
    mirrorDraw=mirror.onBeforeRender;mirror.onBeforeRender=()=>{}
    frame.add(mirror);last=0;warning=''
  }
  function beforeViewport(renderer,scene,camera){
    const now=performance.now()
    lighting.apply(now,settings.mirror)
    if(grid)grid.visible=settings.grid&&(!lighting.settings.dark||lighting.settings.darkGrid)
    if(!settings.mirror||!mirror||!frame.visible||camera.isOrthographicCamera)return
    if(last&&now-last<1000/settings.hz)return
    last=now
    const target=renderer.getRenderTarget(),shadow=renderer.shadowMap.autoUpdate,xr=renderer.xr.enabled,visible=mirror.visible,viewport=renderer.getViewport(new T.Vector4()),scissor=renderer.getScissor(new T.Vector4()),scissorTest=renderer.getScissorTest()
    const previousBackground=scene.background
    try{
      // The authored backdrop is CSS and otherwise renders black in the mirror.
      if(!scene.background){const look=ctx.s.look,css=(moods[look.light]||moods.nocturne).bg;const match=css.match(/#[0-9a-f]{6}\b/i);scene.background=new T.Color(solidBackdrop(look)||match?.[0]||'#222b38')}
      root.updateMatrixWorld(true);camera.updateMatrixWorld(true)
      mirrorDraw.call(mirror,renderer,scene,camera)
    }catch(e){warning='Mirror disabled: '+String(e.message||e);settings.mirror=false;frame.visible=false;staticBoxes=staticBoxes.filter(b=>b!==mirrorBounds);if(statusNode)statusNode.textContent=warning;console.warn(warning)}
    finally{scene.background=previousBackground;mirror.visible=visible;renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=shadow;renderer.setRenderTarget(target);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest)}
  }
  function rebuildGround(){
    for(const old of [ground,grid])if(old){old.removeFromParent();old.geometry.dispose();old.material.dispose()}
    ground=new T.Mesh(new T.PlaneGeometry(settings.size,settings.size),new T.MeshStandardMaterial({color:settings.floor,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.025;root.add(ground)
    grid=new T.GridHelper(settings.size,settings.size*2,0x789397,0x626d73);grid.position.y=.005;root.add(grid)
  }
  function sync(){
    if(!table)furniture()
    if(!ground||ground.geometry.parameters.width!==settings.size)rebuildGround()
    ground.material.color.set(settings.floor);grid.visible=settings.grid;table.visible=settings.table;chair.visible=settings.chair;frame.visible=settings.mirror
    mirrorBounds=settings.mirror?bounds(frame):null
    staticBoxes=[settings.table?bounds(table):null,settings.chair?bounds(chair):null,mirrorBounds].filter(Boolean)
  }
  function attach(next){
    if(stage===next)return
    detach();if(!next)return
    sync();stage=next;stage.scene.add(root);lighting.attach(stage);stage.onBeforeViewport.add(beforeViewport);last=0
  }
  function detach(){lighting.detach();if(stage){stage.onBeforeViewport.delete(beforeViewport);root.removeFromParent();stage=null}}
  function boxes(){
    if(!settings.collision||!table)return []
    return [...staticBoxes,...items.filter(i=>i.collision).map(i=>i.box)].filter(Boolean)
  }
  function release(node){
    const resources=new Set()
    node.traverse(o=>{if(o.geometry)resources.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[]){resources.add(m);for(const v of Object.values(m))if(v?.isTexture)resources.add(v)}})
    node.removeFromParent();for(const r of resources)r.dispose?.()
  }
  async function add(file){
    if(!file||busy)return
    if(items.length>=12)throw Error('Maximum 12 imported props in this preview.')
    if(!/\.glb$/i.test(file.name)||file.size>64*1024*1024)throw Error('Use an embedded GLB under 64 MiB.')
    busy=true;let node
    try{
      node=await readLocalGLB(file)
      let triangles=0
      node.traverse(o=>{if(o.isMesh){const g=o.geometry;triangles+=(g.index?.count??g.attributes.position?.count??0)/3*(o.isInstancedMesh?o.count:1)}})
      if(!Number.isFinite(triangles)||triangles>500000)throw Error('Use a prop below 500,000 triangles for the preview.')
      const b=bounds(node);if(!b)throw Error('No finite mesh bounds found.')
      const group=new T.Group();group.add(node);node.position.y-=b.minY
      group.position.set(-2.5,0,2.5+items.length*.5);root.add(group)
      selected=record(file.name.slice(0,90),group);selected.triangles=Math.round(triangles);return selected
    }catch(e){if(node)release(node);throw e}finally{busy=false}
  }
  function panel(changed){
    const status=span('hint'),assets=div('stack'),p=div('pad stack');statusNode=status
    const update=()=>{sync();changed();status.textContent=warning||'Static props · preview only. Stop hides the environment.'}
    const setting=(key,list,label)=>row(label,select(label,list,String(settings[key]),v=>{settings[key]=Number(v);if(key==='resolution'&&frame)rebuildMirror();update()}))
    function drawAssets(){
      assets.replaceChildren()
      if(!items.length){assets.append(info('No imported props.'));return}
      if(!selected||!items.includes(selected))selected=items[0]
      assets.append(row('Selected prop',select('Selected prop',items.map(i=>[String(i.id),i.name]),String(selected.id),id=>{selected=items.find(i=>String(i.id)===id);drawAssets()})))
      const item=selected,n=item.node
      function number(label,value,min,max,step,apply){
        const field=h('input');field.type='number';field.min=min;field.max=max;field.step=step;field.value=String(value);field.setAttribute('aria-label',label)
        field.onchange=()=>{const v=Number(field.value);if(!Number.isFinite(v))return;const c=Math.max(min,Math.min(max,v));field.value=c;apply(c);item.box=bounds(n);update()};return row(label,field)
      }
      assets.append(info(item.triangles.toLocaleString()+' triangles'),number('Position X',n.position.x,-50,50,.1,v=>n.position.x=v),number('Position Z',n.position.z,-50,50,.1,v=>n.position.z=v),number('Height',n.position.y,-2,10,.1,v=>n.position.y=v),number('Rotation Y',Math.round(n.rotation.y*180/Math.PI),-180,180,5,v=>n.rotation.y=v*Math.PI/180),number('Scale',n.scale.x,.05,10,.05,v=>n.scale.setScalar(v)),toggle('Static collision',item.collision,v=>{item.collision=v;update()}),button('Remove selected prop',()=>{items.splice(items.indexOf(item),1);release(n);selected=null;drawAssets();update()},'Trash2','secondary fill'))
    }
    const file=h('input');file.type='file';file.accept='.glb';file.setAttribute('aria-label','Import local GLB asset')
    file.onchange=async()=>{if(!file.files?.[0])return;file.disabled=true;status.textContent='Loading local asset…';try{await add(file.files[0]);drawAssets();update()}catch(e){status.textContent=String(e.message||e)}finally{file.value='';file.disabled=false}}
    const color=h('input');color.type='color';color.value=settings.floor;color.onchange=()=>{settings.floor=color.value;update()}
    p.append(h('h3','','Environment & assets'),setting('size',[[10,'10 m'],[20,'20 m'],[50,'50 m'],[100,'100 m']],'Arena size'),toggle('Show grid',settings.grid,v=>{settings.grid=v;update()}),row('Floor color',color),toggle('Table',settings.table,v=>{settings.table=v;update()}),toggle('Chair',settings.chair,v=>{settings.chair=v;update()}),toggle('Real-time mirror',settings.mirror,v=>{settings.mirror=v;last=0;update()}),setting('resolution',[[128,'128 px'],[256,'256 px'],[512,'512 px'],[1024,'1024 px']],'Mirror resolution'),setting('hz',[[5,'5 Hz'],[10,'10 Hz'],[15,'15 Hz'],[30,'30 Hz']],'Mirror update cap'),toggle('Static obstacle collisions',settings.collision,v=>{settings.collision=v;update()}),lighting.panel(()=>{last=0;update()}),h('h3','','Import assets'),info('Import local, self-contained GLB files you are authorized to use. Position, rotate and scale props. Collision uses bounding boxes, not full mesh or rigid-body dynamics. Imported assets are not saved or exported.'),file,assets,status)
    drawAssets();return p
  }
  return {settings,attach,detach,boxes,panel}
}
