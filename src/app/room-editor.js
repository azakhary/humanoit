import {h,attr,button,div,row,info} from './ui.js'
import {checkedRoom,defaultRoom,editRoomPerimeter,roomNodeLimit,setRoomWallVertical,roomCornerPlanes,roomCornerHeight,setRoomFlatCeiling,setRoomCornerHeight,roomWallFace,roomWallTop,toggleRoomRidge} from '../studio/room-geometry.js'
import {roomPhotoPixels,roomPointPhoto,dragRoomCornerPhoto,calibrateRoomVerticals,photoRay,rayPhoto,hitRoomPerimeter,roomWallAtPhoto} from '../studio/room-photo.js'

// A disposable draft editor over the actual equirectangular photo, not a
// second scene editor. Only Apply commits settings, as one undo operation.
export function editRoomDialog(settings,texture){
  const image=roomPhotoPixels(texture),photo=h('canvas')
  photo.width=image.width;photo.height=image.height
  photo.getContext('2d').putImageData(new ImageData(image.pixels,image.width,image.height),0,0)
  const dialog=attr(h('dialog','window'),{'aria-label':'Edit room perimeter'})
  dialog.style.width='min(1320px, 96vw)'
  const canvas=attr(h('canvas'),{'aria-label':'Panorama room perimeter editor'})
  canvas.width=1600;canvas.height=800
  Object.assign(canvas.style,{width:'100%',height:'auto',display:'block',touchAction:'none',cursor:'crosshair',background:'#222'})
  const g=canvas.getContext('2d'),W=canvas.width,H=canvas.height
  let draft={...settings,room:checkedRoom(settings.room,settings.cameraHeightMeters)},active='floor',drag=null,marks=null,result=null,selectedWall=null,selectedCorner=null,ridgeMode=false,ridgeStart=null
  const status=attr(info(''),{'aria-live':'polite'}),instructions=info('Floor (cyan) and ceiling (yellow) edit independently. Double-click an edge to add a node or a node to remove it. Click a wall to lock its plane. Uncheck Flat ceiling for independent heights; Shift-drag to adjust height only.')
  const message=text=>{status.textContent=text;status.hidden=!text}
  const height=attr(h('input','pg-field-input'),{type:'number',step:'.01',min:Math.max(1,settings.cameraHeightMeters+.05),max:30,'aria-label':'Wall height (m)'})
  const heightRow=row('Wall height (m)',height)
  const variable=()=>draft.room.ceilingEnabled&&!!draft.room.ceilingHeightsMeters
  height.onchange=()=>{
    if(!variable()||selectedCorner!==null)change(setRoomCornerHeight(draft.room,selectedCorner,Number(height.value)))
    sync()
  }
  const ceiling=attr(h('input'),{type:'checkbox','aria-label':'Enable ceiling perimeter'})
  ceiling.checked=draft.room.ceilingEnabled
  ceiling.onchange=()=>{
    if(!change({...draft.room,ceilingEnabled:ceiling.checked}))ceiling.checked=draft.room.ceilingEnabled
    if(!ceiling.checked){active='floor';selectedWall=null;selectedCorner=null}
    sync();draw()
  }
  const flat=attr(h('input'),{type:'checkbox','aria-label':'Flat ceiling'})
  flat.onchange=()=>{change(setRoomFlatCeiling(draft.room,flat.checked));sync();draw()}
  const vertical=attr(h('input'),{type:'checkbox','aria-label':'Vertical wall'})
  vertical.onchange=()=>{
    if(selectedWall!==null&&draft.room.ceilingEnabled)change(setRoomWallVertical(draft.room,selectedWall,vertical.checked))
    sync();draw()
  }
  const ridge=button('Roof ridge',()=>{
    ridgeMode=!ridgeMode;ridgeStart=null;drag=null;selectedWall=null;selectedCorner=null
    message(ridgeMode?'Click two non-adjacent ceiling nodes to add or remove a ridge.':'')
    sync();draw()
  },'','secondary')
  const auto=button('Auto pitch / roll',()=>{
    if(marks){marks=null;auto.textContent='Auto pitch / roll';message('');sync();draw();return}
    marks=[];drag=null;selectedWall=null;selectedCorner=null;ridgeMode=false;ridgeStart=null;auto.textContent='Cancel calibration';sync()
    message('Click the bottom and top of the first vertical wall edge.');draw()
  },'','secondary')
  const apply=button('Apply',()=>{
    try{result={room:checkedRoom(draft.room,draft.cameraHeightMeters),pitch:draft.pitch,roll:draft.roll};dialog.close('apply')}
    catch(e){message(e.message)}
  },'','primary')
  const sync=()=>{
    ceiling.checked=draft.room.ceilingEnabled
    flat.checked=!draft.room.ceilingHeightsMeters;flat.disabled=marks!==null||ridgeMode||!draft.room.ceilingEnabled
    ceiling.disabled=marks!==null||ridgeMode
    ridge.disabled=marks!==null||!variable();ridge.textContent=ridgeMode?'Cancel ridge':'Roof ridge'
    auto.disabled=ridgeMode
    const label=variable()?'Corner height (m)':'Wall height (m)'
    heightRow.firstChild.textContent=label;height.setAttribute('aria-label',label)
    height.disabled=marks!==null||ridgeMode||(variable()&&selectedCorner===null)
    height.value=variable()?(selectedCorner===null?'':roomCornerHeight(draft.room,selectedCorner)):draft.room.ceilingHeightMeters
    height.placeholder=variable()&&selectedCorner===null?'Select corner':''
    vertical.disabled=marks!==null||ridgeMode||!draft.room.ceilingEnabled||selectedWall===null
    vertical.checked=selectedWall!==null&&!!draft.room.verticalWalls?.[selectedWall]
    apply.disabled=marks!==null||ridgeMode
  }
  function change(room){
    try{draft={...draft,room:checkedRoom(room,draft.cameraHeightMeters)};sync();message('');draw();return true}
    catch(e){message(e.message);return false}
  }
  const yFor=(key,i)=>key==='floor'?-draft.cameraHeightMeters:roomCornerHeight(draft.room,i)-draft.cameraHeightMeters
  const pixel=uv=>[uv[0]*W,uv[1]*H]
  const uvFor=(p,key,i)=>roomPointPhoto(p,yFor(key,i),draft)
  // Draw straight 3D edges as curved panorama lines, splitting at the seam.
  const segments=[],nodes=[]
  function segment(a,b,color,width,record){
    if(b[0]-a[0]>W/2)b=[b[0]-W,b[1]]
    else if(a[0]-b[0]>W/2)b=[b[0]+W,b[1]]
    for(const shift of [-W,0,W]){
      const p=[a[0]+shift,a[1]],q=[b[0]+shift,b[1]]
      g.beginPath();g.moveTo(...p);g.lineTo(...q);g.strokeStyle='#111';g.lineWidth=width+2;g.stroke()
      g.strokeStyle=color;g.lineWidth=width;g.stroke()
      if(record)segments.push({...record,p,q})
    }
  }
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
  const color=key=>key==='floor'?'#49d7f4':'#ffd66d'
  // Follow straight 3D wall boundaries in the panorama. Unwrap around
  // the seam before filling, so a selected wall never highlights the room
  // on the opposite side. A face containing a pole gets a border only.
  function wallHighlight(i,selected){
    const vertices=roomWallFace(draft.room,i).map(([x,y,z])=>[[x,z],y-draft.cameraHeightMeters])
    const path=[pixel(roomPointPhoto(...vertices[0],draft))]
    for(let k=0;k<vertices.length;k++){
      const [a,ay]=vertices[k],[b,by]=vertices[(k+1)%vertices.length]
      for(let n=1;n<=48;n++){
        const t=n/48,p=pixel(roomPointPhoto(mix(a,b,t),ay+(by-ay)*t,draft))
        const previous=path[path.length-1][0]
        while(p[0]-previous>W/2)p[0]-=W
        while(previous-p[0]>W/2)p[0]+=W
        path.push(p)
      }
    }
    const locked=!!draft.room.verticalWalls?.[i]
    const fill=locked?(selected?'rgba(91,222,141,.29)':'rgba(91,222,141,.13)'):'rgba(255,255,255,.20)'
    const border=locked?'#5bde8d':'#fff'
    for(const shift of [-W,0,W]){
      g.beginPath()
      path.forEach(([x,y],k)=>k?g.lineTo(x+shift,y):g.moveTo(x+shift,y))
      if(Math.abs(path.at(-1)[0]-path[0][0])<W/2){
        g.closePath();g.fillStyle=fill;g.fill()
      }
      g.strokeStyle=border;g.lineWidth=selected?6:3;g.stroke()
    }
  }
  function draw(){
    g.drawImage(photo,0,0,W,H);segments.length=0;nodes.length=0
    if(draft.room.ceilingEnabled){
      for(let i=0;i<draft.room.floor.length;i++)if(draft.room.verticalWalls?.[i]&&i!==selectedWall)wallHighlight(i,false)
      if(selectedWall!==null)wallHighlight(selectedWall,true)
    }
    const keys=draft.room.ceilingEnabled?['floor','ceiling']:['floor']
    if(draft.room.ceilingEnabled)for(let i=0;i<draft.room.floor.length;i++){
      const a=draft.room.floor[i],[x,z,h]=roomWallTop(draft.room,i)[0],b=[x,z]
      let last=pixel(uvFor(a,'floor'))
      for(let n=1;n<=32;n++){
        const t=n/32,p=mix(a,b,t),y=yFor('floor')+h*t
        const next=pixel(roomPointPhoto(p,y,draft));segment(last,next,'#ddd',1);last=next
      }
    }
    for(const key of keys){
      const points=draft.room[key],selected=key===active
      for(let i=0;i<points.length;i++){
        const j=(i+1)%points.length,a=points[i],b=points[j],ay=yFor(key,i),by=yFor(key,j)
        let last=pixel(uvFor(a,key,i))
        for(let step=1;step<=48;step++){
          const t=step/48,next=pixel(roomPointPhoto(mix(a,b,t),ay+(by-ay)*t,draft))
          segment(last,next,color(key),selected?3:2,{key,index:i,t0:(step-1)/48,t1:t});last=next
        }
      }
      for(let index=0;index<points.length;index++){
        const [x,y]=pixel(uvFor(points[index],key,index))
        const chosen=key==='ceiling'&&(selectedCorner===index||ridgeStart===index)
        nodes.push({key,index,p:[x,y]})
        for(const offset of [-W,0,W]){
          g.beginPath();g.arc(x+offset,y,chosen?10:selected?8:6,0,Math.PI*2);g.fillStyle=color(key);g.fill();g.lineWidth=2;g.strokeStyle=chosen?'#fff':'#131313';g.stroke()
        }
      }
    }
    if(variable())for(const [a,b] of draft.room.ceilingRidges??[]){
      const p=draft.room.ceiling[a],q=draft.room.ceiling[b],ay=yFor('ceiling',a),by=yFor('ceiling',b)
      let last=pixel(uvFor(p,'ceiling',a))
      for(let n=1;n<=48;n++){
        const t=n/48,next=pixel(roomPointPhoto(mix(p,q,t),ay+(by-ay)*t,draft))
        segment(last,next,'#ff86d4',3);last=next
      }
    }
    if(marks){
      for(let i=0;i<marks.length;i++){
        const [x,y]=pixel(marks[i]);g.fillStyle='#ff86d4';g.beginPath();g.arc(x,y,8,0,Math.PI*2);g.fill()
        if(i%2===1){
          const a=photoRay(marks[i-1]),b=photoRay(marks[i]);let last=pixel(marks[i-1])
          for(let j=1;j<=32;j++){const next=pixel(rayPhoto(a.clone().lerp(b,j/32)));segment(last,next,'#ff86d4',3);last=next}
        }
      }
    }
  }
  const coords=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height]}
  const tolerance=()=>12*W/canvas.getBoundingClientRect().width
  const hitAt=p=>hitRoomPerimeter(p,nodes,segments,W,tolerance(),active)
  function selectPerimeter(key,index=null){
    active=key;selectedWall=null;selectedCorner=key==='ceiling'?index:null;sync();draw()
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0)return
    const p=coords(e)
    if(marks){
      marks.push([p[0]/W,p[1]/H])
      if(marks.length===4){
        try{draft={...draft,...calibrateRoomVerticals(draft,marks)};marks=null;auto.textContent='Auto pitch / roll';message('Camera tilt calibrated. Check the perimeter before applying.')}
        catch(err){marks=[];message(err.message+' Mark two edges again.')}
      }else message(['','Click the top of the first vertical edge.','Click the bottom of a second vertical edge.','Click the top of the second vertical edge.'][marks.length])
      sync();draw();return
    }
    const hit=hitAt(p)
    if(ridgeMode){
      if(hit?.key!=='ceiling'||hit.kind!=='node'){message('Choose a ceiling node.');return}
      if(ridgeStart===null){ridgeStart=hit.index;message('Choose the other ridge endpoint.');draw();return}
      if(ridgeStart===hit.index){ridgeStart=null;message('Choose the first ridge endpoint.');draw();return}
      if(change(toggleRoomRidge(draft.room,ridgeStart,hit.index))){
        ridgeMode=false;ridgeStart=null;sync();draw()
      }
      return
    }
    if(!hit){selectedCorner=null;selectedWall=roomWallAtPhoto([p[0]/W,p[1]/H],draft);sync();draw();return}
    selectPerimeter(hit.key,hit.kind==='node'?hit.index:null)
    if(hit.kind==='node'){
      const planes=hit.key==='ceiling'?roomCornerPlanes(draft.room,hit.index):[]
      const heightOnly=hit.key==='ceiling'&&(planes.length>1||e.shiftKey)
      drag={key:hit.key,index:hit.index,pointer:e.pointerId,offset:[0,0],heightOnly}
      if(heightOnly||planes.length){
        // Preserve the grab offset, including handles that cross the seam.
        const [u,v]=uvFor(draft.room.ceiling[hit.index],'ceiling',hit.index)
        drag.offset=[((u-p[0]/W+.5)%1+1)%1-.5,v-p[1]/H]
      }
      canvas.setPointerCapture(e.pointerId)
    }
  }
  canvas.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId)return
    const p=coords(e),key=drag.key
    try{
      const uv=[p[0]/W+drag.offset[0],Math.max(0,Math.min(1,p[1]/H+drag.offset[1]))]
      change(dragRoomCornerPhoto(draft,key,drag.index,uv,drag.heightOnly))
    }catch(err){message(err.message)}
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null}
  canvas.ondblclick=e=>{
    if(marks||ridgeMode)return
    const hit=hitAt(coords(e))
    if(!hit)return
    selectPerimeter(hit.key)
    if(hit.kind==='node'){
      if(draft.room[hit.key].length===3){message('A perimeter needs at least three corners.');return}
      change(editRoomPerimeter(draft.room,hit.key,hit.index));return
    }
    if(hit.kind==='edge'){
      if(draft.room[hit.key].length>=roomNodeLimit){message('A perimeter supports up to '+roomNodeLimit+' corners.');return}
      change(editRoomPerimeter(draft.room,hit.key,hit.index,hit.t))
    }
  }
  const reset=button('Reset perimeter',()=>{
    const room={...defaultRoom(),rotationAnchor:draft.room.rotationAnchor??draft.rotation??0};draft={...draft,room};active='floor';marks=null;selectedWall=null;selectedCorner=null;ridgeMode=false;ridgeStart=null;auto.textContent='Auto pitch / roll';message('');sync();draw()
  },'','secondary')
  const tools=div('line',div('stack',h('label','',ceiling,' Enable ceiling perimeter'),h('label','',flat,' Flat ceiling')),
    attr(h('label','',vertical,' Vertical wall'),{title:'Keep this wall in a vertical plane. Ceiling nodes can slide along it; Shift-drag changes height only.'}),ridge,auto,reset)
  tools.style.flexWrap='wrap'
  dialog.append(div('modal-top',h('h2','','Edit room perimeter')),
    div('modal-main',instructions,tools,heightRow,canvas,status,
      div('modal-bottom',button('Cancel',()=>dialog.close(),'','secondary'),apply)))
  document.body.append(dialog);sync();draw()
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='apply'?result:null)}
    dialog.showModal()
  })
}
