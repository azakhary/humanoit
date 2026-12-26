// The chart that the makeup of src/portrait is painted in, for the GNM head: 2048 units
// square, the middle of the face at 1024, height counted down from the crown. Both lids
// meet at the waterline there, and both lips at the line between them.
import {lashLines,rims,seam,sites,vermilion,waterlines} from './places.js'

const middle=1024,size=2048
const lip={corner:174,line:1200}
const upperLip=u=>lip.line-85*(1-u*u)**.66-2*Math.exp(-(((u-.6)/.28)**2))+10*Math.exp(-((u/.155)**2))
const lowerLip=u=>lip.line+77*(1-u**2.55)**.59
// Named places by distance from the middle and height.
const marks=[
  ['noseTip',0,935],['dorsum',0,890],['bridge',0,855],['nasalRoot',0,745],['glabella',0,672],['noseBase',0,1052],['nostrilRim',80,1028],
  ['nostrilWing',122,1000],['wingBase',142,1030],['noseSidewall',84,860],
  ['forehead',0,430],['foreheadCurve',0,540],['foreheadSide',330,470],['innerBrow',96,662],['browArch',290,628],['browTail',430,656],['outerLidFold',372,724],
  ['malar',430,930],['midCheek',330,1000],['cheekMiddle',330,1110],['smileLine',212,1090],['temple',560,620],['zygomaticArch',600,890],
  ['chinFold',0,1322],['chinPoint',0,1510],['underChin',0,1660],['jawAngle',640,1240],['jawLine',430,1440],['chinSide',190,1480],
  ['tragus',672,945],['upperHelix',760,760],['earlobe',710,1130]
]

export function makeupChart(point){
  const rows=[]
  const add=(id,x,y)=>{
    const [px,py,pz]=point(id)
    rows.push([[Math.abs(px),py,pz],[x,y]])
  }
  for(const [name,x,y] of marks)add(sites[name],x,y)
  // Along the eye, from the tear duct to the outer corner.
  const share=(row,k)=>{
    const [from,to,at]=[row[0],row.at(-1),row[k]].map(id=>point(id)[0])
    return Math.max(0,Math.min(1,(at-from)/(to-from)))
  }
  const eye=t=>148+204*t,arch=t=>4*t*(1-t)
  for(const [rows,height] of [[[rims[0],lashLines[0]],t=>767-2*arch(t)+22*(1-t)**6+6*t**6],[[rims[1],lashLines[1]],t=>795+3*(1-t)**6-16*t**6],
    [[waterlines[0]],t=>777+10*(1-t)**6],[[waterlines[1]],t=>789-4*t**6]])
    for(const row of rows)for(let k=0;k<row.length;k+=2)add(row[k],eye(share(row,k)),height(share(row,k)))
  const corner=point(seam.at(-1))[0]
  for(const id of seam.filter((_,k)=>k%2===0)){
    const u=Math.min(1,point(id)[0]/corner)
    add(id,lip.corner*u,lip.line)
  }
  for(const [row,edge] of [[vermilion.upper,upperLip],[vermilion.lower,lowerLip]])for(const id of row.slice(0,-1)){
    const u=Math.min(1,point(id)[0]/corner)
    add(id,lip.corner*u,edge(u))
  }
  const [across,down]=spline(rows),ear=point(sites.tragus)[2]
  return ([x,y,z])=>{
    const p=[Math.abs(x),y,z],dx=Math.max(0,Math.min(middle-2,Math.max(across(p),z<ear?700+12*(ear-z):0)))
    return [(middle+Math.sign(x)*dx)/size/2,1-Math.max(0,Math.min(size,down(p)))/size]
  }
}

// The smoothest functions through values at scattered points.
function spline(rows){
  const n=rows.length,m=n+4,a=Array.from({length:m},()=>new Float64Array(m+2))
  const apart=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])
  rows.forEach(([p,value],i)=>{
    rows.forEach(([q],j)=>{a[i][j]=apart(p,q)})
    a[i][i]-=.02
    ;[1,...p].forEach((v,c)=>{a[i][n+c]=a[n+c][i]=v})
    a[i].set(value,m)
  })
  for(let k=0;k<m;k++){
    let best=k
    for(let i=k+1;i<m;i++)if(Math.abs(a[i][k])>Math.abs(a[best][k]))best=i
    ;[a[k],a[best]]=[a[best],a[k]]
    for(let i=0;i<m;i++){
      const f=i===k?0:a[i][k]/a[k][k]
      if(f)for(let j=k;j<m+2;j++)a[i][j]-=f*a[k][j]
    }
  }
  return [0,1].map(c=>{
    const w=a.map((row,k)=>row[m+c]/row[k])
    return p=>{
      let sum=w[n]+w[n+1]*p[0]+w[n+2]*p[1]+w[n+3]*p[2]
      for(let i=0;i<n;i++)sum+=w[i]*apart(p,rows[i][0])
      return sum
    }
  })
}
