// A first guess at the camera of a photo: how the average head has to turn, move and
// grow for its flat shadow to fall on the landmarks.
import {defaults} from './solve.js'

const degrees=180/Math.PI

export function startCamera(world,uv,sigma,weight){
  const n=sigma.length,w=Float64Array.from({length:n},(_,k)=>weight[k]>0?weight[k]/(sigma[k]*sigma[k]+1e-6):0)
  let sum=0
  const mean=[0,0,0],middle=[0,0]
  for(let k=0;k<n;k++){sum+=w[k];for(let c=0;c<3;c++)mean[c]+=w[k]*world[3*k+c];for(let c=0;c<2;c++)middle[c]+=w[k]*uv[2*k+c]}
  mean.forEach((v,c)=>{mean[c]=v/sum});middle.forEach((v,c)=>{middle[c]=v/sum})
  // Least squares for the two rows of a scaled rotation.
  const A=new Float64Array(9),B=[[0,0,0],[0,0,0]]
  for(let k=0;k<n;k++)for(let i=0;i<3;i++){
    const p=world[3*k+i]-mean[i]
    for(let j=0;j<3;j++)A[3*i+j]+=w[k]*p*(world[3*k+j]-mean[j])
    for(let r=0;r<2;r++)B[r][i]+=w[k]*p*(uv[2*k+r]-middle[r])
  }
  const [a,b,c,d,e,f,g,h,i]=A,det=a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g)
  if(!(Math.abs(det)>0))throw Error('Too few landmarks to place the head.')
  const inverse=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d].map(v=>v/det)
  const rows=B.map(row=>[0,1,2].map(r=>inverse[3*r]*row[0]+inverse[3*r+1]*row[1]+inverse[3*r+2]*row[2]))
  const length=v=>Math.hypot(...v),scale=(length(rows[0])+length(rows[1]))/2
  const x=rows[0].map(v=>v/length(rows[0])),dot=x.reduce((s,v,k)=>s+v*rows[1][k],0)
  let y=rows[1].map((v,k)=>v-dot*x[k]);const ly=length(y);y=y.map(v=>v/ly)
  const z=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]
  // The rotation is roll after pitch after yaw: see project in solve.js.
  const pitch=Math.asin(Math.max(-1,Math.min(1,z[1]))),roll=Math.atan2(-x[1],y[1]),yaw=Math.atan2(z[0],z[2])
  const camera=[yaw*degrees,pitch*degrees,roll*degrees,defaults.distance[0],-Math.log(scale)]
  // The middle of the head lies where the shadow of the origin falls.
  return [...camera,middle[0]-scale*(x[0]*mean[0]+x[1]*mean[1]+x[2]*mean[2]),middle[1]-scale*(y[0]*mean[0]+y[1]*mean[1]+y[2]*mean[2])]
}
