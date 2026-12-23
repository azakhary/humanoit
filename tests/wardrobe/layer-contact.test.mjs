import test from 'node:test'
import assert from 'node:assert/strict'
import {PlaneGeometry,Group,Mesh} from 'three'
import {topology} from '../../src/math/mesh.js'
import {solveLayerContact} from '../../src/clothing/garment-contact.js'
import {createGarmentSurface} from '../../src/clothing/garment-layers.js'
function clearShorts(piece,layers){
  const target=createGarmentSurface(piece,{directions:piece.normal,topology:piece.topo})
  solveLayerContact(target,layers.map(geometry=>createGarmentSurface({geometry})),{gap:.004})
}
import {garmentMeshes} from '../../src/studio/garment-meshes.js'
const visibleShorts=group=>garmentMeshes(group,null,'bottom','sandShorts').map(mesh=>mesh.geometry)

test('only currently worn Sand shorts contribute contact geometry',()=>{
  const figure=new Group(),layer=new Group(),mesh=new Mesh(new PlaneGeometry())
  layer.userData.ultrahumanGarment={type:'sandShorts'}
  figure.add(layer,new Mesh(new PlaneGeometry()))
  layer.add(mesh)
  assert.deepEqual(visibleShorts(figure),[mesh.geometry])
  layer.visible=false
  assert.deepEqual(visibleShorts(figure),[])
  layer.visible=true
  figure.remove(layer)
  assert.deepEqual(visibleShorts(figure),[])
})

function trousers(){
  const geometry=new PlaneGeometry(.1,.1,10,10)
  const {position,normal}=geometry.attributes
  return {geometry,normal:normal.array,topo:topology(position.count,geometry.index.array)}
}

test('trousers clear the highest seam, spread lift locally and refit after edits',()=>{
  const piece=trousers(),p=piece.geometry.attributes.position
  const fabric=new PlaneGeometry(.04,.04).translate(0,0,.006)
  const trim=new PlaneGeometry(.004,.004).translate(0,0,.012)
  clearShorts(piece,[trim,fabric])
  assert.ok(Math.abs(p.getZ(60)-.016)<1e-6)
  assert.ok(p.getZ(61)>.01&&p.getZ(61)<.016)
  assert.equal(p.getZ(0),0)
  trim.translate(0,0,-.03)
  for(let i=0;i<p.count;i++)p.setZ(i,0)
  clearShorts(piece,[trim,fabric])
  assert.ok(Math.abs(p.getZ(60)-.010)<1e-6)
})

test('an opposing leg or a distant panel does not lift trousers',()=>{
  const piece=trousers(),p=piece.geometry.attributes.position
  const original=p.array.slice()
  clearShorts(piece,[new PlaneGeometry(.1,.1).rotateY(Math.PI).translate(0,0,.01),
    new PlaneGeometry(.1,.1).translate(0,0,-.02)])
  assert.deepEqual(p.array,original)
})

test('a trim patch between vertex probes lifts the covering face',()=>{
  const piece=trousers(),g=piece.geometry,p=g.attributes.position
  const ids=g.index.array.slice(0,3)
  let x=0,y=0
  for(const i of ids){x+=p.getX(i)/3;y+=p.getY(i)/3}
  clearShorts(piece,[new PlaneGeometry(.001,.001).translate(x,y,.008)])
  for(const i of ids)assert.ok(p.getZ(i)>.0119)
})
