// The shared skin shader reads two values per vertex: surface curvature in
// 1/mm, measured on the neutral mesh, and the traced tissue thickness in mm.
export function skinOptics(positions,normals,indices,shade){
  const n=positions.length/3,sum=new Float32Array(n),count=new Uint16Array(n)
  for(let t=0;t<indices.length;t+=3)for(let k=0;k<3;k++){
    const a=indices[t+k],b=indices[t+(k+1)%3]
    const length=Math.hypot(positions[3*a]-positions[3*b],positions[3*a+1]-positions[3*b+1],positions[3*a+2]-positions[3*b+2])
    const turn=Math.hypot(normals[3*a]-normals[3*b],normals[3*a+1]-normals[3*b+1],normals[3*a+2]-normals[3*b+2])
    const curve=turn/Math.max(.001,1000*length)
    sum[a]+=curve;sum[b]+=curve;count[a]++;count[b]++
  }
  const data=new Float32Array(2*n)
  for(let i=0;i<n;i++){
    data[2*i]=Math.min(.5,sum[i]/Math.max(1,count[i]))
    data[2*i+1]=shade[3*i+2]*32/255
  }
  return data
}
