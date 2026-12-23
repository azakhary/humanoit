import test from 'node:test'
import assert from 'node:assert/strict'
import {containerBindHost,isContainerEnvironment} from '../../services/container-env.mjs'

test('container detection honors explicit overrides',()=>{
  assert.equal(isContainerEnvironment({env:{HUMANOIT_IN_CONTAINER:'1'},exists:()=>false,readText:()=>{throw Error('missing')}}),true)
  assert.equal(isContainerEnvironment({env:{HUMANOIT_IN_CONTAINER:'0'},exists:()=>true,readText:()=>'/docker/'}),false)
})

test('container detection recognizes standard markers',()=>{
  assert.equal(isContainerEnvironment({env:{},exists:path=>path==='/.dockerenv',readText:()=>''}),true)
  assert.equal(isContainerEnvironment({env:{},exists:()=>false,readText:()=>'/kubepods/pod123'}),true)
  assert.equal(isContainerEnvironment({env:{},exists:()=>false,readText:()=>'/init.scope'}),false)
})

test('container binding is opt-in only for container execution',()=>{
  assert.equal(containerBindHost(false),'127.0.0.1')
  assert.equal(containerBindHost(true),'0.0.0.0')
})
