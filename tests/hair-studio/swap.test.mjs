import test from 'node:test'
import assert from 'node:assert/strict'
import {canSwapHair,swapHair} from '../../src/hair-studio/swap.js'

const style=(cut,id)=>({look:{hair:'studio',groom:{cut},hairColor:'#502e27',showHair:true,head:'none',shade:'studio',skin:'tan'},
  attachments:id?{groom:{id},face:{id:'map'}}:{face:{id:'map'}}})
function editor(){
  const calls=[],s={engine:'epic',targets:{2:640},wardrobe:{items:[{id:'skirt'}]},...style('custom','old')}
  const studio={assetId:'old',attach(id,data){calls.push(['attach',id,data]);studio.assetId=id}}
  const stage={model:{positions:new Float32Array(3)},look:{...structuredClone(s.look),clothing:true},figure:{studio},
    restyle:changes=>calls.push(['restyle',changes]),update(){assert.fail('the outfit was fitted again')}}
  const ctx={s,stage,motion:{},footLift:{},clothing:{},origin:{id:'saved'},saveId:'saved',
    checkpoint:()=>({s:structuredClone(ctx.s),origin:ctx.origin}),remember:prev=>calls.push(['remember',prev]),
    rememberSelection:()=>calls.push(['selection']),panel:()=>calls.push(['panel']),repaint:()=>calls.push(['repaint']),
    async setup(state,options){calls.push(['setup',options]);ctx.s=state}}
  return {ctx,calls,stage}
}
const next=(ctx,change)=>({...structuredClone(ctx.s),...change})

test('a new hairstyle replaces only the hair and keeps one undo step',async()=>{
  const {ctx,calls}=editor(),{s}=ctx,state=next(ctx,style('custom','new'))
  assert.equal(await swapHair(ctx,state,async id=>'bytes of '+id),true)
  assert.deepEqual(calls.map(c=>c[0]),['attach','restyle','remember','selection','panel','repaint'])
  assert.deepEqual(calls[0],['attach','new','bytes of new'])
  assert.deepEqual(Object.keys(calls[1][1]),['hair','groom','hairColor','showHair'])
  assert.equal(calls[2][1].s.attachments.groom.id,'old')
  assert.equal(ctx.s.attachments.groom.id,'new')
  assert.equal(ctx.s.wardrobe,s.wardrobe)
  assert.equal(ctx.s.targets,s.targets)
  assert.equal(s.attachments.groom.id,'old')
})

test('a procedural cut drops the old strands without reading a file',async()=>{
  const {ctx,calls}=editor()
  assert.equal(await swapHair(ctx,next(ctx,style('lob')),()=>assert.fail('read')),true)
  assert.deepEqual(calls[0],['attach',undefined,null])
})

test('anything other than a plain hair change uses the full setup',async()=>{
  const cases=[
    ({ctx})=>{ctx.s.look.head='cap';ctx.stage.look.head='cap'},
    ({ctx})=>{ctx.stage.look.shade='clay'},
    ({ctx})=>{ctx.s.look.hair='none'},
    ({ctx})=>{ctx.s.look.groom.pending=true},
    ({ctx})=>{ctx.s.engine='other'},
    ({ctx})=>{ctx.stage=undefined},
    ({stage})=>{stage.model.preview={}},
    ({ctx})=>{ctx.motion.dynamic=true},
    ({ctx})=>{ctx.motion.loading=true},
    ({ctx})=>{ctx.motion.baking=true},
    ({ctx})=>{ctx.clothing.baking='skirt'},
    ({ctx})=>{ctx.clothing.wearPending=true},
    ({ctx})=>{ctx.footLift.active=true},
    ({ctx})=>{ctx.hairPreview={}},
    ({ctx})=>{ctx.comparing=true},
    ({ctx})=>{ctx.pending={}},
    ({ctx})=>{ctx.motion.active=true},
    ({stage})=>{stage.model.loadPreview={}},
    ({stage})=>{stage.model.externalPressure={psi:5}},
    ({ctx})=>{ctx.s.attachments.groomHair={id:'strands'}},
    ({stage})=>{stage.look.bodyEditing=true},
    ({stage})=>{stage.look.clothing=false},
    ({ctx})=>{ctx.s.wardrobe.items=[]}
  ]
  for(const change of cases){
    const view=editor()
    change(view)
    const state=next(view.ctx,style('custom','new'))
    assert.equal(canSwapHair(view.ctx,state),false,change.toString())
    assert.equal(await swapHair(view.ctx,state),false)
    assert.deepEqual(view.calls,[])
  }
})

test('a setting that the new look drops also uses the full setup',()=>{
  const {ctx,stage}=editor()
  ctx.s.look.sceneBackground=stage.look.sceneBackground='studio'
  const state=next(ctx,style('custom','new'))
  assert.equal(canSwapHair(ctx,{...state,look:{...state.look,sceneBackground:'studio'}}),true)
  assert.equal(canSwapHair(ctx,state),false)
})

test('showing or hiding the outfit uses the full setup',()=>{
  const {ctx,stage}=editor(),state=next(ctx,style('lob'))
  state.look.clothing=false
  assert.equal(canSwapHair(ctx,state),false)
  stage.look.clothing=false
  assert.equal(canSwapHair(ctx,state),true)
  state.look.clothing=true
  assert.equal(canSwapHair(ctx,state),false)
})

test('hidden or missing clothing does not prevent a swap, and derived flags are ignored',()=>{
  const {ctx,stage}=editor()
  stage.look.meshTop=false
  assert.equal(canSwapHair(ctx,next(ctx,style('lob'))),true)
  ctx.s.wardrobe.items=[];stage.look.clothing=false
  assert.equal(canSwapHair(ctx,next(ctx,style('lob'))),true)
})

test('a project opened during the read is left alone',async()=>{
  for(const key of ['s','stage']){
    const {ctx,calls}=editor(),other={}
    assert.equal(await swapHair(ctx,next(ctx,style('custom','new')),async()=>{ctx[key]=other}),true)
    assert.equal(ctx[key],other)
    assert.deepEqual(calls,[])
  }
})

test('a hairstyle that cannot be drawn restores the previous character',async()=>{
  const {ctx,calls,stage}=editor()
  stage.restyle=()=>{throw Error('Invalid hair')}
  await assert.rejects(swapHair(ctx,next(ctx,style('custom','new')),async()=>'bytes'),/Invalid hair/)
  assert.equal(ctx.s.attachments.groom.id,'old')
  assert.deepEqual(calls.at(-1),['setup',{origin:{id:'saved'},fit:false,restore:true}])
  assert.ok(!calls.some(c=>c[0]==='remember'))
})
