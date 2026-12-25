import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {drawing,names} from '../../src/app/icons.ts'

async function sources(dir){
  const found=[]
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name)
    if(entry.isDirectory())found.push(...await sources(path))
    else if(/\.(m?js|jsx|tsx)$/.test(entry.name))found.push(path)
  }
  return found
}

test('every icon the editor asks for exists',async()=>{
  const missing=[]
  for(const path of await sources('src')){
    const text=await readFile(path,'utf8')
    assert.doesNotMatch(text,/from ['"]lucide(-react)?['"]/,path)
    for(const [,name] of text.matchAll(/\b(?:icon|drawIcon|make)\('([A-Z][A-Za-z0-9]+)'/g))
      if(!names.includes(name))missing.push(name+' in '+path)
  }
  assert.deepEqual(missing,[])
})
test('Remix shapes are filled and the few Lucide ones are lines',()=>{
  assert.equal(drawing('Search')[0].fill,'currentColor')
  assert.equal(drawing('Bone')[0].fill,'none')
  assert.throws(()=>drawing('toString'),/Unknown icon/)
  assert.ok(names.filter(name=>drawing(name)[0].fill==='none').length<=5)
})
