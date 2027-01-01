import test from 'node:test'
import assert from 'node:assert/strict'
import {getUI,keepHairTools} from '../../src/hair-studio/panel-state.js'

test('undo and redo keep the hair page and brush but not picked locks',()=>{
  const now={},undone={},redone={}
  Object.assign(getUI(now),{edit:true,page:'Edit',tool:'Comb',size:90,strength:35,zone:2,guideFilter:[4,7],groupIndex:1,token:3,busy:true})
  keepHairTools(now,undone)
  keepHairTools(undone,redone)
  for(const state of [undone,redone]){
    const ui=getUI(state)
    assert.deepEqual([ui.mode,ui.edit,ui.page,ui.tool,ui.size,ui.strength,ui.zone],['Library',true,'Edit','Comb',90,35,2])
    for(const key of ['guideFilter','groupIndex','token','busy'])assert.equal(ui[key],undefined,key)
  }
  getUI(undone).tool='Puff'
  assert.equal(getUI(now).tool,'Comb')
})

test('an open hair draft or an unvisited hair panel starts fresh after undo',()=>{
  const draft={},next={}
  Object.assign(getUI(draft),{mode:'Generate',draft:{},tool:'Cut'})
  keepHairTools(draft,next)
  keepHairTools({},next)
  assert.equal(getUI(next).mode,'Library')
  assert.equal(getUI(next).tool,'Orbit')
  assert.equal(getUI(next).draft,undefined)
})
