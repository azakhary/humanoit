import {attr,button,div,h,pressed,select,span} from './ui.js'
import {profile} from '../dynamics/engine.js'
import {balanceFit} from '../dynamics/balance-figure.js'
import * as muscle from '../dynamics/muscle-drive.js'
import {balancePose} from '../motion/balance-pose.js'
import {balanceView} from './balance-view.js'
import './balance-lab.css'

const {balanceStep}=muscle
const tasks={walk:'Walk',run:'Run',raise:'Heel raise',stand:'Stand'}
const stop={tilt:'Unrecoverable tilt',height:'Lost height'}
const fmt=(x,n=0)=>Number(x.toFixed(n)).toFixed(n)
const row=(...items)=>div('ab-row',...items)

export function openBalanceLab(ctx,load=profile(ctx.s.dynamics)){
  const host=attr(h('dialog','ab-lab'),{'aria-label':'Autonomous balance'})
  document.body.append(host)
  try{
    host.showModal()
    const dispose=mount(host,ctx,load)
    host.addEventListener('close',()=>{dispose();host.remove()},{once:true})
    return host
  }catch(error){host.remove();throw error}
}

// A preview is an isolated physical initial-value problem. No animation
// player, saved project parameter, editor clock or scene pose is modified.
function mount(host,ctx,load){
  const body=ctx.runtime.root,{model}=ctx
  const fit=balanceFit(body,model.rest)
  const pose=balancePose(body,model,ctx.s)
  const options={carriedMass:0,carryForward:20,carrySide:0,carryHeight:30,mode:'walk',mass:Math.max(35,Math.min(140,.7*load.weight)),
    friction:Math.min(1.5,load.friction*.01),strength:1}
  const canvas=attr(h('canvas'),{'aria-label':'Floating body, applied load and ground reaction'})
  const eye={yaw:.72,elevation:.12,height:2.03,focus:.82,marks:true}
  let scale=0
  for(let i=1;i<model.rest.positions.length;i+=3)scale=Math.max(scale,model.rest.positions[i]/1.66)
  for(const key of ['height','focus'])eye[key]*=scale
  let lights=true,positions,revision=0,lastDraw=-Infinity
  let state,view,last,request,dt=0,paused=false,hit=0,until=0,magnitude=15
  const status=attr(span('ab-status'),{role:'status'})
  const note=span('ab-note')
  const close=button('Close',()=>host.close(),'X')
  const groups={legs:'Both legs',calf:'Right calf',quads:'Right quads',shin:'Right shin'}
  let target='legs'
  const group=select('Motor group',groups,target,key=>{
    target=key
    if(state?.cut&&!state.failed){muscle.setLegCut(state,target);update()}
  },'ab-target')
  const cut=button('Cut signals',()=>{
    muscle.setLegCut(state,state.cut?null:target)
    update()
  },'','ab-hit','Block excitations only. Activation and tendon force do not vanish instantly.')
  const light=button('Activity',()=>{lights=!lights;update()})
  const details=h('p','','Muscle-driven preview · 240 Hz. Colours indicate estimated activity per muscle group, not pressure. Drag to orbit. Unstable trials stop at loss of balance.')
  const level=['Quads','Hamstrings','Calf','Shin'].map(name=>{
    const n=span('ab-num')
    return {node:div('ab-stat',span('',name+' · L / R'),n),
      set:(a,b)=>n.textContent=fmt(100*a)+' / '+fmt(100*b)+' %'}
  })
  const meter=div('ab-activity',level.map(r=>r.node))
  const choices=Object.entries(tasks).map(([key,name])=>button(name,()=>reset(key)))
  const pause=button('Pause',()=>{
    paused=!paused;last=null;update();schedule()
  })
  const step=button('1 tick',()=>{paused=true;advance();update()})
  const restart=button('Restart',()=>reset(options.mode),'RotateCcw')
  const marks=pressed(button('Forces',()=>{
    pressed(marks,eye.marks=!eye.marks);update()
  }),true)
  const value=(name,unit)=>{
    const v=span('ab-num')
    return {node:div('ab-stat',span('',name),v),set:(x,n=0)=>v.textContent=fmt(x,n)+' '+unit}
  }
  const speed=value('Forward','m/s'),total=value('Support','N')
  const offset=value('Lateral CoM','mm'),heel=value('Heel height','mm')
  const impulse=value('Push','N·s'),clock=value('Time','s')
  const bars=[0,1].map(()=>h('i'))
  const now=span('ab-note'),trace=supportTrace()
  const pushes=['−X','+X','−Z','+Z'].map((name,i)=>button('Push '+name,()=>{
    hit=[0,0,0]
    hit[i<2?0:2]=i%2?1:-1
    until=state.time+.19
    advance({impulse:hit.map(x=>x*magnitude)})
    update()
  },'','ab-hit','Impulse at the mass centre: '+name+' (X lateral, Z forward)'))
  function slider(label,initial,min,max,step,unit,change){
    const input=attr(h('input'),{type:'range',min,max,step,'aria-label':label})
    input.value=initial
    const out=span('ab-out')
    const read=()=>out.textContent=input.value+' '+unit
    read()
    input.oninput=read
    input.onchange=()=>change(Number(input.value))
    return h('label','ab-slider',row(label,out),input)
  }
  const param=(label,key,min,max,step,unit)=>slider(label,options[key],min,max,step,unit,x=>{
    options[key]=x;reset(options.mode)
  })
  const boost=slider('Impulse',magnitude,1,55,1,'N·s',v=>{magnitude=v;impulse.set(v)})
  const tools=row(button('Front',()=>{eye.yaw=0;update()}),button('Side',()=>{eye.yaw=Math.PI/2;update()}),
    button('Oblique',()=>{eye.yaw=.72;update()}),marks)
  const chart=div('ab-meters',clock.node,speed.node,total.node,offset.node,heel.node,impulse.node)
  const info=h('aside','ab-controls',
    h('h2','','Disturbance'),div('ab-push',pushes),boost,
    h('h2','','Initial conditions'),span('ab-note','Changing these values restarts this preview only.'),
    param('Body mass','mass',35,140,.5,'kg'),param('Carried mass','carriedMass',0,60,.5,'kg'),
    param('Forward offset','carryForward',-60,60,1,'cm'),param('Lateral offset','carrySide',-60,60,1,'cm'),
    param('Ankle strength','strength',0,2,.05,'×'),param('Sole friction','friction',0,1.5,.05,'μ'),
    param('Height above hips','carryHeight',-30,90,1,'cm'),
    span('ab-note','White: mass centre. Gold: cargo. Green: ground reaction.'))
  const stage=div('ab-viewport',canvas,status,note)
  const left=div('ab-main',stage,row(row(pause,step,restart),tools),chart,
    div('ab-load',div('ab-bar',...bars),now),meter,trace.node)
  host.append(div('ab-wrap',row(div('',h('small','','Free body   /   3D'),h('h1','','Autonomous balance')),close),
    row(div('ab-tabs',choices),div('ab-tabs',light,group,cut)),
    div('ab-layout',left,info),details))
  let drag
  canvas.onpointerdown=e=>{
    drag={x:e.clientX,y:e.clientY,a:eye.yaw,b:eye.elevation}
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(!drag||!canvas.hasPointerCapture(e.pointerId))return
    eye.yaw=drag.a+(e.clientX-drag.x)*.01
    eye.elevation=Math.max(.01,Math.min(1,drag.b+(e.clientY-drag.y)*.006))
    update()
  }
  canvas.onlostpointercapture=()=>{drag=null}
  function update(){
    for(const b of [step,pause,cut,...pushes])b.disabled=!state||!!state.failed
    pressed(light,lights)
    cut.textContent=state?.cut?'Restore signals':'Cut signals'
    canvas.style.visibility=state?'visible':'hidden'
    if(!state){
      trace.node.hidden=true
      meter.hidden=true
      status.textContent='Unreachable initial stance';status.dataset.lost='true';note.textContent=''
      for(const v of chart.querySelectorAll('.ab-num'))v.textContent='—'
      for(const b of bars)b.style.width='0%'
      now.textContent='Change the load or mass to restart'
      return
    }
    const {v,c,figure:f,time,support,gait,steps,failed}=state
    const origin=gait.v?c[2]:0
    const feet=f.legs.map(({ankle,ball},i)=>({ankle,ball,force:support?.feet[i].force[1]??0}))
    const [l,r]=feet.map(a=>a.force)
    meter.hidden=false
    trace.draw(state)
    const activity=muscle.legActivity(state)
    level.forEach((m,k)=>m.set(activity[0][k],activity[1][k]))
    const frame={feet,revision,activity:lights?activity:null,origin,travel:origin,com:c,payload:state.body.cargo.kg?f.payload:null,
      force:support?.force??[0,0,0],cop:support?.cop}
    const a=gait.v?' · '+steps+' steps':state.recovery?' · Recovery':
      steps?' · Stepped out':gait.mode==='raise'?' · '+state.lift.stage:''
    pause.textContent=paused?'Resume':'Pause'
    status.textContent=failed?'Balance lost · '+stop[failed]:(paused?'Paused':tasks[gait.mode])+a
    status.dataset.lost=String(!!failed)
    note.textContent=state.cut?groups[state.cut]+' · signals off':time<until?'Impulse '+(hit[0]?'X':'Z')+' '+fmt(hit.reduce((x,y)=>x+y)*magnitude)+' N·s':
      gait.v?'Goal '+fmt(gait.v,2)+' m/s':fmt(state.body.total,1)+' kg total'
    speed.set(v[2],2);total.set(l+r);heel.set(1000*Math.max(...f.legs.map(a=>a.heel)))
    impulse.set(magnitude);clock.set(time,2);offset.set(c[0]*1000)
    for(const [i,w] of [l,r].entries())bars[i].style.width=(l+r?100*w/(l+r):0)+'%'
    now.textContent=state.count?(l+r?'L '+fmt(l)+' N    /    R '+fmt(r)+' N':'Flight · no contact'):'Ready'
    positions??=pose(state).positions
    view.draw(positions,frame,{...eye,hit:time<until?hit:0})
  }
  function reset(mode){
    options.mode=mode;paused=false;dt=until=hit=0;last=null
    positions=null;revision++
    choices.forEach((el,i)=>pressed(el,Object.keys(tasks)[i]===mode))
    try{state=muscle.startBalance(fit,options)}
    catch(error){
      if(!(error instanceof RangeError))throw error
      state=null;paused=true
    }
    update();schedule()
  }
  function advance(push){
    state=muscle.balanceTick(state,push)
    trace.add(state)
    positions=null;revision++
    if(state.failed)paused=true
  }
  function schedule(){
    if(!paused&&!document.hidden&&request==null)request=requestAnimationFrame(tick)
  }
  function visible(){
    last=null;schedule()
  }
  function tick(ms){
    request=null
    if(paused||document.hidden)return
    if(last!=null){
      dt+=Math.min(.1,(ms-last)*.001)
      if(dt>=balanceStep&&ms-lastDraw>=1000/60-.5){
        lastDraw=ms
        while(dt>=balanceStep&&!paused){advance();dt-=balanceStep}
        update()
      }
    }
    last=ms;schedule()
  }
  view=balanceView(canvas,{rest:model.rest.positions,indices:body.triangles})
  const resize=new ResizeObserver(update)
  try{
    reset('walk')
    resize.observe(canvas)
    document.addEventListener('visibilitychange',visible)
  }catch(error){dispose();throw error}
  function dispose(){
    document.removeEventListener('visibilitychange',visible)
    cancelAnimationFrame(request);resize.disconnect();view.dispose()
  }
  return dispose
}

// Keep one value per physics tick, not one per animation frame: even
// a slow draw must not miss a brief impact or an entire flight phase.
function supportTrace(){
  const canvas=attr(h('canvas','ab-trace'),{'aria-label':'Vertical support over the last three seconds'})
  const ctx=canvas.getContext('2d')
  const title=span('ab-note')
  const node=div('',title,canvas)
  const n=Math.round(3/balanceStep),samples=new Float32Array(n)
  function add({support,count}){
    samples[(count-1)%n]=support.force[1]
  }
  function draw({body,count}){
    node.hidden=false
    const w=canvas.clientWidth*2,h=116
    if(!w)return
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const weight=9.81*body.total,start=Math.max(0,count-n)
    let peak=0
    for(let i=start;i<count;i++)peak=Math.max(peak,samples[i%n])
    const scale=Math.max(1.25*weight,peak)
    const y=f=>h-4-(h-10)*f/scale
    title.textContent='Both feet · 3 s · dashed: '+fmt(weight)+' N · peak: '+(count?fmt(peak)+' N':'—')
    ctx.clearRect(0,0,w,h)
    ctx.strokeStyle='#f6cd7c'
    ctx.setLineDash([8,7]);ctx.lineWidth=2
    ctx.beginPath();ctx.moveTo(0,y(weight));ctx.lineTo(w,y(weight));ctx.stroke()
    ctx.setLineDash([]);ctx.strokeStyle='#69e0c3';ctx.lineWidth=3
    ctx.beginPath()
    for(let i=start;i<count;i++)ctx.lineTo(w*(1-(count-i)/n),y(samples[i%n]))
    ctx.stroke()
  }
  return {node,add,draw}
}
