// The published head holds the same mesh as the head of the body, numbered in
// another order. Walk both quad meshes together from a corner known to be the
// same and carry each named expression across.

function halfEdges(quads){
  const edges=new Map()
  for(let f=0;f<quads.length;f+=4)for(let k=0;k<4;k++)edges.set(quads[f+k]*65536+quads[f+(k+1)%4],f+k)
  return edges
}
const next=(corner,n=1)=>corner-corner%4+(corner%4+n)%4

// Corners a and b start the same quad. Returns false when the meshes differ.
function walk(a,b,A,B,map,taken){
  const queue=[[a,b]],seen=new Set(),pairs=[]
  const undo=()=>{for(const [i,j] of pairs){map[i]=-1;taken.delete(j)}return false}
  while(queue.length){
    const [p,q]=queue.pop(),face=p-p%4
    if(seen.has(face))continue
    seen.add(face)
    for(let k=0;k<4;k++){
      const i=A.quads[next(p,k)],j=B.quads[next(q,k)]
      if(map[i]===j)continue
      if(map[i]>=0||taken.has(j))return undo()
      map[i]=j;taken.add(j);pairs.push([i,j])
    }
    for(let k=0;k<4;k++){
      const x=A.edges.get(A.quads[next(p,k+1)]*65536+A.quads[next(p,k)])
      const y=B.edges.get(B.quads[next(q,k+1)]*65536+B.quads[next(q,k)])
      if((x===undefined)!==(y===undefined))return undo()
      if(x!==undefined)queue.push([x,y])
    }
  }
  return true
}

// The sides and the diagonal of a quad, seen from one of its corners.
function outline(p,mesh,corner){
  const i=3*mesh.quads[corner]
  return [1,2,3].flatMap(n=>{
    const j=3*mesh.quads[next(corner,n)]
    return [p[j]-p[i],p[j+1]-p[i+1],p[j+2]-p[i+2]]
  })
}

// Body vertex of every head vertex, from read(name) of the arrays of the published head and the
// arrays of a converted body. The skins share their first corner. The
// eyes, teeth and tongue have one shape in both files and lie at nearly the
// same offset from the head joint, which tells left from right.
export function bodyOfHead(read,body){
  const head={positions:read('template_vertex_positions').data,quads:Uint32Array.from(read('quads').data)}
  const joint=3*read('joint_names').data.indexOf('head'),pivot=3*body.jointNames.indexOf('head')
  const at=read('template_joint_positions').data,offset=[0,1,2].map(c=>body.templateJoints[pivot+c]-at[joint+c])
  const group=body.groupNames.indexOf('head')
  const inHead=new Set(body.groupIds.slice(body.groupOffsets[group],body.groupOffsets[group+1])),quads=[]
  for(let f=0;f<body.quads.length;f+=4){
    const quad=body.quads.subarray(f,f+4)
    if(quad.every(i=>inHead.has(i)))quads.push(...quad)
  }
  const A={quads:head.quads,edges:halfEdges(head.quads)},B={quads,edges:halfEdges(quads)}
  const map=new Int32Array(head.positions.length/3).fill(-1),taken=new Set()
  if(!walk(0,0,A,B,map,taken))throw Error('The GNM expressions belong to another body mesh.')
  for(let p=0;p<A.quads.length;p+=4){
    const i=A.quads[p]
    if(map[i]>=0)continue
    const shape=outline(head.positions,A,p),near=[]
    for(let q=0;q<quads.length;q++){
      if(taken.has(quads[q])||outline(body.template,B,q).some((v,k)=>Math.abs(v-shape[k])>2e-6))continue
      near.push([Math.hypot(...offset.map((v,k)=>body.template[3*quads[q]+k]-head.positions[3*i+k]-v)),q])
    }
    near.sort((a,b)=>a[0]-b[0])
    if(!near.some(([,q])=>walk(p,q,A,B,map,taken)))throw Error('The GNM expressions belong to another body mesh.')
  }
  return map
}
