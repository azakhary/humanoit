// The published hand has a vertex about every four millimetres, so a bent
// knuckle puts its whole turn on one or two edges and its outline shows
// corners. The rims of the lids show the same corners in front of the eyeball. This
// splits the quads of the fingers and lids in four. The new vertices lie on the
// smooth surface through the published ones, which keep their places.

// Offsets from the middle of an edge or quad: vertex ids with their weights. parts
// says which quads to split, one part of the body after the other.
export function splitQuads(quads,parts,first){
  const around=new Map()
  for(let f=0;f<quads.length;f+=4)for(let k=0;k<4;k++){
    const v=quads[f+k]
    if(!around.has(v))around.set(v,[])
    around.get(v).push([quads[f+(k+1)%4],quads[f+(k+3)%4]])
  }
  // The edge that runs on through b, where four quads meet.
  function beyond(b,c){
    const rows=around.get(b)
    if(rows.length!==4||new Set(rows.flat()).size!==4)return -1
    const beside=new Set(rows.filter(row=>row.includes(c)).flat())
    return rows.flat().find(v=>!beside.has(v))??-1
  }
  const midpoints=new Map(),vertices=[],faces=[]
  const key=(a,b)=>a<b?a+'/'+b:b+'/'+a
  const merge=rows=>{
    const sum=new Map()
    for(const [row,s] of rows)for(const [v,w] of row)sum.set(v,(sum.get(v)??0)+s*w)
    return [...sum].filter(([,w])=>w)
  }
  function add(parents,rule){
    vertices.push({parents,ids:rule.map(([v])=>v),weights:rule.map(([,w])=>w)})
    return first+vertices.length-1
  }
  function middle(b,c){
    const id=key(b,c)
    if(!midpoints.has(id)){
      const rule=[[[[b,.5],[c,.5]],1]]
      for(const [from,to] of [[b,c],[c,b]]){
        const a=beyond(from,to)
        if(a>=0)rule.push([[[from,1],[a,-1]],1/16])
      }
      const row=merge(rule)
      midpoints.set(id,{index:add([b,c],row),row})
    }
    return midpoints.get(id)
  }
  const split=new Set(),starts=[]
  for(const chosen of parts){
    starts.push(vertices.length)
    for(let f=0;f<quads.length;f+=4){
      const quad=Array.from(quads.slice(f,f+4))
      if(split.has(f)||!chosen(quad))continue
      split.add(f)
      const mids=quad.map((v,k)=>middle(v,quad[(k+1)%4]))
      const centre=add(quad,merge([...mids.map(m=>[m.row,.5]),[quad.map(v=>[v,1]),-.25]]))
      for(let k=0;k<4;k++)faces.push([quad[k],mids[k].index,centre,mids[(k+3)%4].index])
    }
  }
  return {split,starts,vertices:flatten(vertices),faces,midpoint:(a,b)=>midpoints.get(key(a,b))?.index}
}

// Every pose walks these rows, so they are kept in flat arrays.
function flatten(vertices){
  const offsets=new Uint32Array(vertices.length+1)
  for(const [n,{ids}] of vertices.entries())offsets[n+1]=offsets[n]+ids.length
  return {count:vertices.length,parents:vertices.map(v=>v.parents),offsets,
    ids:Uint32Array.from(vertices.flatMap(v=>v.ids)),weights:Float32Array.from(vertices.flatMap(v=>v.weights))}
}

// Places the new vertices from one of them on. They follow all the others.
export function settle({count,offsets,ids,weights},positions,from=0){
  let at=positions.length-3*(count-from)
  for(let n=from;n<count;n++){
    let x=0,y=0,z=0
    for(let k=offsets[n];k<offsets[n+1];k++){
      const i=3*ids[k],w=weights[k]
      x+=w*positions[i];y+=w*positions[i+1];z+=w*positions[i+2]
    }
    positions[at++]=x;positions[at++]=y;positions[at++]=z
  }
  return positions
}

// The same in a pose. What the hand controls sculpt onto a new vertex at rest
// turns with its bones.
export function settlePose(vertices,rest,{offsets,jointIds,weights},palette,out,from=0){
  settle(vertices,out,from)
  const first=out.length/3-vertices.count
  for(let n=from;n<vertices.count;n++){
    const v=first+n,k=3*v
    let x=rest[k],y=rest[k+1],z=rest[k+2]
    for(let i=vertices.offsets[n];i<vertices.offsets[n+1];i++){
      const a=3*vertices.ids[i],w=vertices.weights[i]
      x-=w*rest[a];y-=w*rest[a+1];z-=w*rest[a+2]
    }
    if(x*x+y*y+z*z<1e-14)continue
    for(let h=offsets[v];h<offsets[v+1];h++){
      const j=12*jointIds[h],s=weights[h]
      for(let c=0;c<3;c++)out[k+c]+=s*(palette[j+4*c]*x+palette[j+4*c+1]*y+palette[j+4*c+2]*z)
    }
  }
}
