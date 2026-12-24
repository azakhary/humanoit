// Texture coordinates. Google's own put the skin of the head in the upper left quarter of
// one square and the body in the rest. The face tile of the editor is that quarter and the
// body tile the whole square, so textures made for the published body fit both.
import {makeupChart} from './head/makeup-chart.js'

// Splits the welded vertices where the coordinates part. The first rows are the vertices
// themselves. uv addresses the face makeup, tileUV the two tiles.
// point gives a vertex, or one of the published head, on the reference face.
export function tileLayout({triangles,coordinates,count,point,publishedPoint}){
  const place=makeupChart(publishedPoint),onFace=(u,v)=>u<.5&&v>.51
  const baseIndex=Array.from({length:count},(_,i)=>i),uv=new Array(2*count).fill(0),tileUV=new Array(2*count).fill(0)
  const indices=new Uint32Array(triangles.length),rows=Array.from({length:count},()=>[])
  for(let k=0;k<triangles.length;k+=3){
    const ids=triangles.subarray(k,k+3),face=onFace(coordinates[2*k],coordinates[2*k+1])
    for(let c=0;c<3;c++){
      const [u,v]=coordinates.subarray(2*(k+c),2*(k+c)+2),i=ids[c]
      const tile=face?[u,2*v-1]:[.5+.5*u,v]
      let row=rows[i].find(row=>Math.abs(row.tile[0]-tile[0])+Math.abs(row.tile[1]-tile[1])<1e-5)
      if(!row){
        const at=rows[i].length?baseIndex.push(i)-1:i
        row={at,tile}
        rows[i].push(row)
        const chart=face?place(point(i)):tile
        uv[2*at]=chart[0];uv[2*at+1]=chart[1]
        tileUV[2*at]=tile[0];tileUV[2*at+1]=tile[1]
      }
      indices[k+c]=row.at
    }
  }
  return {indices,baseIndex:Uint32Array.from(baseIndex),uv:Float32Array.from(uv),tileUV:Float32Array.from(tileUV)}
}

const turn=2*Math.PI
// Where the left foot lies in the square, beside the published leg: the foot and a row for
// each toe.
const area={foot:[.758,.884,.01,.121],toes:[.89,.992,.01,.121]}
// The foot this body has of its own, cut along the sole and unrolled from the ankle to the
// toes, and each toe on its own. loop: the vertices of the published ankle. Returns the
// coordinates of the corners of a face of the asset.
export function unrollFoot(asset,loop){
  const points=[...loop]
  for(let i=0;i<asset.positions.length;i+=3)points.push(asset.positions.slice(i,i+3))
  const own=points.map((_,j)=>{
    const stored=asset.weights[j-loop.length]??[]
    let bone='',most=0
    for(let k=0;k<stored.length;k+=2)if(stored[k+1]>most){most=stored[k+1];bone=asset.weightBones[stored[k]]}
    return /toe/.test(bone)?bone.split('_')[0]:'foot'
  })
  const middle=c=>loop.reduce((sum,p)=>sum+p[c],0)/loop.length
  const toes=[...new Set(asset.weightBones.filter(name=>/toe/.test(name)).map(name=>name.split('_')[0]))]
  const charts=new Map([['foot',bentTube(points,[middle(0),middle(1),middle(2)],asset.joints.ball,Math.max(...loop.map(p=>p[2])))]])
  for(const toe of toes)charts.set(toe,capsule(points.filter((_,j)=>own[j]===toe),asset.joints[toe+'_01'],asset.joints[toe+'_03']))
  const faces=[],reach=new Map([...charts.keys()].map(name=>[name,[Infinity,-Infinity,Infinity,-Infinity]]))
  for(let f=0;f<asset.faces.length;f+=4){
    const ids=asset.faces.slice(f,f+4),names=ids.map(j=>own[j]),name=names.sort((a,b)=>names.filter(n=>n===b).length-names.filter(n=>n===a).length)[0]
    const at=ids.map(j=>charts.get(name)(points[j])),limits=reach.get(name)
    for(const p of at){
      p[0]-=turn*Math.round((p[0]-at[0][0])/turn)
      limits[0]=Math.min(limits[0],p[0]);limits[1]=Math.max(limits[1],p[0]);limits[2]=Math.min(limits[2],p[1]);limits[3]=Math.max(limits[3],p[1])
    }
    faces.push({name,at})
  }
  const row=(area.toes[3]-area.toes[2])/toes.length
  return f=>{
    const {name,at}=faces[f/4],[left,right,low,high]=reach.get(name),n=toes.indexOf(name)
    const [u0,u1,v0,v1]=n<0?area.foot:[...area.toes.slice(0,2),area.toes[2]+n*row,area.toes[2]+(n+.9)*row]
    return at.map(([angle,length])=>[u0+(u1-u0)*(angle-left)/(right-left),v1-(v1-v0)*(length-low)/(high-low)])
  }
}

// Angle around and distance along a tube that turns from the leg into the foot around the
// front of the ankle.
function bentTube(points,ankle,ball,front){
  const ahead=[ball[0]-ankle[0],ball[2]-ankle[2]],size=Math.hypot(...ahead),[dx,dz]=ahead.map(v=>v/size)
  const local=([x,y,z])=>[(x-ankle[0])*dz-(z-ankle[2])*dx,y,(x-ankle[0])*dx+(z-ankle[2])*dz]
  const pivot=[ankle[1]+.003,front-ankle[2]+.004],bend=.07,step=.004
  function along(p){
    const [side,y,forward]=local(p),down=pivot[0]-y,back=pivot[1]-forward
    if(back<=0)return [side,down,bend*turn/4-back]
    return [side,Math.hypot(down,back),bend*Math.max(0,Math.atan2(down,back))]
  }
  const rings=[]
  for(const p of points){
    const [side,out,length]=along(p),ring=rings[Math.round(length/step)]??=[Infinity,-Infinity,Infinity,-Infinity]
    ring[0]=Math.min(ring[0],side);ring[1]=Math.max(ring[1],side);ring[2]=Math.min(ring[2],out);ring[3]=Math.max(ring[3],out)
  }
  const centres=rings.map(r=>[(r[0]+r[1])/2,(r[2]+r[3])/2]),known=n=>centres[Math.max(0,Math.min(centres.length-1,n))]??centres.find(Boolean)
  return p=>{
    const [side,out,length]=along(p),n=Math.floor(length/step),t=length/step-n
    const [a,b]=[known(n),known(n+1)],[x,y]=a.map((v,c)=>v+t*(b[c]-v))
    return [Math.atan2(side-x,y-out),length]
  }
}
// The same for a toe, whose rounded tip runs on to its pole.
function capsule(points,from,to){
  const axis=to.map((v,c)=>v-from[c]),size=Math.hypot(...axis),d=axis.map(v=>v/size)
  const along=p=>p.reduce((sum,v,c)=>sum+(v-from[c])*d[c],0),tip=Math.max(...points.map(along)),round=.007
  const side=[d[2],0,-d[0]],wide=Math.hypot(...side),s=side.map(v=>v/wide)
  const up=[d[1]*s[2]-d[2]*s[1],d[2]*s[0]-d[0]*s[2],d[0]*s[1]-d[1]*s[0]]
  return p=>{
    const t=along(p),off=p.map((v,c)=>v-from[c]-t*d[c]),a=off.reduce((sum,v,c)=>sum+v*s[c],0),b=off.reduce((sum,v,c)=>sum+v*up[c],0)
    const beyond=t-tip+round
    return [Math.atan2(a,b),beyond<=0?t:tip-round+round*Math.atan2(beyond,Math.hypot(a,b))]
  }
}
