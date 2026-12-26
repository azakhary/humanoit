// The neutral GNM head in the frame of the reference face, where the editor's
// lids, nose, lips, brows and jaw fields are written. The two heads are nearly the
// same size, so the chart is a shift, corrected smoothly at matching features.
import {smooth} from '../../math/mesh.js'
import {backward,cholesky,forward} from '../likeness/cholesky.js'
import {reference,rims,seam} from './places.js'

const shift=[0,5.5,-23],reach=13
// Points of a resting body, in metres, moved as a whole to where the reference head is.
export const toReference=points=>Float32Array.from(points,(v,k)=>v+.001*shift[k%3])
// Lid curves of the reference face, see src/portrait/periocular.js. Next to the nose the lower
// one passes up to .7 mm over the line of tears of the shader. Saved faces and the converted
// package are told on this chart, so a change of it changes them.
const lids={from:19.5,to:48,upper:x=>13.4-.029*(x-33)**2+.024*(x-33),lower:x=>2.39+.0205*(x-34)**2,
  fold:x=>4.07+.045*(x-33)}
// The line where the lips meet.
export const lipLine=x=>-63.2-1.75*smooth(7,25,x)

const kernel=(p,q)=>{
  const a=Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])/reach
  return (1+a)*Math.exp(-a)
}
const reflect=([x,y,z])=>[-x,y,z]

// point gives a published vertex of the neutral body in millimetres, with
// height relative to 1.6 m, folds the vertices along the fold of the upper lid. The
// result carries any such point to the reference.
export function referenceChart(point,folds){
  const marks=reference.map(([id,...target])=>[point(id),target])
  const [upper,lower]=rims.map(row=>row.map(point))
  const start=upper[0][0]-1.4,end=upper.at(-1)[0]+2.4
  const folded=x=>lids.upper(x)+lids.fold(x)
  for(const [row,curve] of [[upper,lids.upper],[lower,lids.lower],[folds.map(point),folded]])for(const p of row){
    const x=lids.from+(lids.to-lids.from)*(p[0]-start)/(end-start)
    marks.push([p,[x,curve(x),p[2]+shift[2]]])
  }
  const corner=point(seam.at(-1))[0]
  for(const p of seam.map(point)){
    const x=p[0]*25/corner
    marks.push([p,[x,lipLine(x),p[2]+shift[2]-.012*x*x]])
  }
  for(const mark of marks)if(Math.abs(mark[0][0])<.5){mark[0]=[0,...mark[0].slice(1)];mark[1]=[0,...mark[1].slice(1)]}
  // The move across the face turns its sign from one half to the other. The other two are even.
  const n=marks.length,odd=new Float64Array(n*n),even=new Float64Array(n*n)
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    const near=kernel(marks[i][0],marks[j][0]),far=kernel(marks[i][0],reflect(marks[j][0]))
    odd[i*n+j]=near-far+(i===j?.02:0);even[i*n+j]=near+far+(i===j?.02:0)
  }
  if(!cholesky(odd,n)||!cholesky(even,n))throw Error('This GNM head does not fit the reference face.')
  const [dx,dy,dz]=[odd,even,even].map((factor,c)=>{
    const x=Float64Array.from(marks,([p,target])=>target[c]-p[c]-shift[c])
    forward(factor,n,x);backward(factor,n,x)
    return x
  })
  return p=>{
    // Below the neck the body keeps its own place.
    const head=smooth(-190,-110,p[1])
    if(!head)return p.slice()
    const move=shift.slice()
    if(p[1]>-150&&p[2]>20)for(let i=0;i<n;i++){
      const near=kernel(p,marks[i][0]),far=kernel(p,reflect(marks[i][0]))
      move[0]+=dx[i]*(near-far);move[1]+=dy[i]*(near+far);move[2]+=dz[i]*(near+far)
    }
    return p.map((v,c)=>v+head*move[c])
  }
}
