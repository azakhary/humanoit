import {test} from 'node:test'
import assert from 'node:assert/strict'
import {correspondences,drawMatches} from '../../src/app/auto-align/overlay.js'

// Marks lie up to some millimetres beside the vertex that stands for them. Drawn at the
// vertex, a face that fits its photo perfectly showed a gap at every mark.
test('a mark beside its vertex shows no gap on a face that fits the photo',()=>{
  const item={id:'photo',flip:false,rotation:12,height:.3,x:.02,y:.01},unit=1000,cx=400,floor=500,turn=-item.rotation*Math.PI/180
  const onScreen=(x,y)=>[cx+unit*(item.x+item.height*(x*Math.cos(turn)-y*Math.sin(turn))),floor-unit*(item.y+item.height*(x*Math.sin(turn)+y*Math.cos(turn)))]
  const vertices=[[.1,.2],[-.15,.05],[.02,-.2]],beside=[[.01,-.004],[-.006,.012],[0,0]]
  const marks=vertices.map(([x,y],id)=>({id,vertex:true,beside:{x:beside[id][0],y:beside[id][1]},photo:{x:x+beside[id][0],y:y+beside[id][1]}}))
  const markers={dataset:{}},pair={matches:correspondences({marks},item,true),markers,unit,cx,floor,item:()=>item}
  drawMatches(pair,{positions:[]},(_,id)=>onScreen(...vertices[id]),true,true)
  const lines=markers.innerHTML.match(/M[-\d.]+,[-\d.]+L[-\d.]+,[-\d.]+/g).map(d=>d.match(/-?[\d.]+/g).map(Number))
  assert.equal(lines.length,3)
  for(const [a,b,c,d] of lines)assert.ok(Math.hypot(a-c,b-d)<.2,'a gap of '+Math.hypot(a-c,b-d).toFixed(1)+' pixels')
})
