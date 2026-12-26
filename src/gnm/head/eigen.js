// Eigenvectors of a small symmetric matrix by cyclic Jacobi rotations, largest
// first. The sign of each is fixed by its largest entry.
export function eigen(matrix){
  const n=matrix.length,a=matrix.map(row=>Float64Array.from(row))
  const v=Array.from({length:n},(_,i)=>{const row=new Float64Array(n);row[i]=1;return row})
  let scale=0
  for(let i=0;i<n;i++)scale+=a[i][i]**2
  for(let sweep=0;sweep<30;sweep++){
    let off=0
    for(let i=0;i<n;i++)for(let j=0;j<i;j++)off+=a[i][j]**2
    if(off<=1e-20*scale)break
    for(let p=0;p<n-1;p++)for(let q=p+1;q<n;q++){
      if(!a[p][q])continue
      const theta=(a[q][q]-a[p][p])/(2*a[p][q])
      const t=(theta<0?-1:1)/(Math.abs(theta)+Math.hypot(theta,1)),c=1/Math.hypot(t,1),s=t*c
      for(let k=0;k<n;k++){const x=a[k][p],y=a[k][q];a[k][p]=c*x-s*y;a[k][q]=s*x+c*y}
      const rp=a[p],rq=a[q],vp=v[p],vq=v[q]
      for(let k=0;k<n;k++){
        const x=rp[k],y=rq[k];rp[k]=c*x-s*y;rq[k]=s*x+c*y
        const z=vp[k],w=vq[k];vp[k]=c*z-s*w;vq[k]=s*z+c*w
      }
    }
  }
  return v.map((vector,i)=>{
    const peak=vector.reduce((best,x)=>Math.abs(x)>Math.abs(best)?x:best,0)
    return {value:a[i][i],vector:peak<0?vector.map(x=>-x):vector}
  }).sort((x,y)=>y.value-x.value)
}
