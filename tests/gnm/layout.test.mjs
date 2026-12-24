import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {addonPath} from '../../services/addon-path.mjs'
import {loadGnmBytes} from '../../src/gnm/index.js'
import {rootVertex,faceRootLookup} from '../../src/studio/fiber-roots.js'

const file=addonPath('body/gnm.bin'),skip=!existsSync(file)&&'The GNM body is not installed.'
const body=skip?null:loadGnmBytes(readFileSync(file))
const corners=function*(){for(let k=0;k<body.indices.length;k+=3)yield [k,...body.indices.subarray(k,k+3)]}

test('the tiles share the surface of the body, and no face crosses from one to the other',{skip},()=>{
  assert.ok(body.indices.every((row,k)=>body.baseIndex[row]===body.triangles[k]),'a corner moved')
  for(const [,...ids] of corners()){
    const sides=new Set(ids.map(i=>body.tileUV[2*i]<.5))
    assert.equal(sides.size,1)
    assert.equal(sides.has(true),ids.every(i=>body.uv[2*i]<.5),'makeup reaches the body')
  }
})
// Baked materials of two places in one texel would show each other's folds and seams.
test('no two parts of the skin lie over each other in a tile',{skip},()=>{
  const size=1024,owner=new Int32Array(2*size*size).fill(-1),at=(i,c)=>(c?size:2*size)*body.tileUV[2*i+c]
  let shared=0,filled=0
  for(const [k,a,b,c] of corners()){
    const [ax,ay,bx,by,cx,cy]=[a,b,c].flatMap(i=>[at(i,0),at(i,1)]),area=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay)
    if(Math.abs(area)<1e-9)continue
    for(let y=Math.ceil(Math.min(ay,by,cy));y<Math.max(ay,by,cy);y++)for(let x=Math.ceil(Math.min(ax,bx,cx));x<Math.max(ax,bx,cx);x++){
      const v=((bx-ax)*(y-ay)-(x-ax)*(by-ay))/area,u=((x-ax)*(cy-ay)-(cx-ax)*(y-ay))/area
      if(Math.min(u,v,1-u-v)<1e-4)continue
      const cell=y*2*size+x
      if(owner[cell]>=0&&owner[cell]!==k)shared++
      else filled++
      owner[cell]=k
    }
  }
  assert.ok(filled>.5*size*size)
  assert.ok(shared<.002*filled,shared+' of '+filled+' texels are used twice')
})
test('the left and right half wear the same makeup, and the back of the head none',{skip},()=>{
  const {head,uv,anchor}=body
  for(const name of ['mouthCorner','outerCorner','innerBrow','malar']){
    const [left,right]=[head.sites[name],head.mirrorVertex(head.sites[name])].map(i=>i+head.offset)
    assert.ok(Math.abs(uv[2*left]+uv[2*right]-.5)<.002&&Math.abs(uv[2*left+1]-uv[2*right+1])<.002,name)
  }
  const occiput=head.sites.occiput+head.offset
  assert.ok(anchor[3*occiput+2]<0&&Math.abs(uv[2*occiput]-.25)>.2,'foundation covers the back of the head')
})
test('a hair of the face hangs on the skin it grows from',{skip},()=>{
  const {head}=body,[j,k,l]=head.mesh.triangles.slice(3000,3003).map(i=>3*i)
  const {indices}=faceRootLookup(body)({j,k,l,u:.3,v:.3})
  assert.deepEqual(indices.map(i=>body.baseIndex[i]),[j,k,l].map(offset=>rootVertex(body,offset)))
})
