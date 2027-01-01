import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addGarment,createGarment,createWardrobe,editRegion,resetGarment,resetRegion,
  setBaseCoverage,setFabric
} from '../../src/clothing/wardrobe.js'

const base64=array=>Buffer.from(array.buffer).toString('base64')
const geometry={
  version:3,
  parts:[{region:'cloth',positions:[0,1000,0,100,1000,0,0,1100,0],indices:[0,1,2]}],
  skin:{
    version:1,
    joints:['a'],
    bindJoints:[0,1,0],
    influences:1,
    indices:base64(new Uint16Array(3)),
    weights:base64(new Uint16Array(3).fill(65535))
  }
}
const color='1'.repeat(64),normal='2'.repeat(64),orm='3'.repeat(64)
const authorMaterial=()=>({
  shader:'woven',
  color:'#781e28',
  roughness:0.4,
  colorMap:'asset:'+color,
  normalMap:'asset:'+normal,
  roughnessMap:'asset:'+orm+':orm',
  occlusionMap:'asset:'+orm+':orm'
})

test('resetGarment preserves author look and restores authored materials and baseCoverage',()=>{
  const wardrobe=createWardrobe()
  const material=authorMaterial()
  const item=addGarment(wardrobe,'projectGarment',{
    id:'shirt',
    name:'Shirt',
    geometry,
    author:{material,baseCoverage:'top'},
    regions:{whole:{material},cloth:{material}},
    baseCoverage:'top'
  })
  const expectedAuthor=structuredClone(item.author)
  assert.equal(expectedAuthor.material.color,'#781e28')
  assert.equal(expectedAuthor.material.colorMap,'asset:'+color)
  assert.equal(expectedAuthor.baseCoverage,'top')

  setFabric(item,'whole','denim')
  setBaseCoverage(item,'none')

  const reset=resetGarment(wardrobe,item.id)
  assert.deepEqual(reset.author,expectedAuthor)
  assert.equal(reset.baseCoverage,'top')
  for(const region of Object.values(reset.regions)){
    assert.deepEqual(region.material,expectedAuthor.material)
    assert.notEqual(region.material,reset.author.material)
  }
  assert.notEqual(reset.regions.whole.material,reset.regions.cloth.material)

  editRegion(reset,'cloth','material','color','#112233')
  setBaseCoverage(reset,'none')
  resetRegion(reset,'whole')
  assert.equal(reset.baseCoverage,'top')
  assert.deepEqual(reset.regions.cloth.material,expectedAuthor.material)
})

test('createGarment seeds regions and baseCoverage from author when options.regions is omitted',()=>{
  const item=createGarment('projectGarment',{
    id:'seeded',
    name:'Seeded',
    geometry,
    author:{material:authorMaterial(),baseCoverage:'top'}
  })
  assert.equal(item.author.material.color,'#781e28')
  assert.equal(item.author.material.roughness,0.4)
  assert.equal(item.author.material.colorMap,'asset:'+color)
  assert.equal(item.author.baseCoverage,'top')
  assert.equal(item.baseCoverage,'top')
  for(const region of Object.values(item.regions)){
    assert.deepEqual(region.material,item.author.material)
    assert.notEqual(region.material,item.author.material)
  }
  assert.notEqual(item.regions.whole.material,item.regions.cloth.material)
})
