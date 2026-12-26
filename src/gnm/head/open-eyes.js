// Gives the published body adult eyes: see eye-form.js. Every published movement and
// component is carried to them, so lids that met still meet and stay off the eyeball.
import {clamp} from '../../math/mesh.js'
import {groupVertices} from '../format.js'
import {eyeForm,fleshShare,nearEye} from './eye-form.js'
import {lashLines,rims,waterlines} from './places.js'

// Rings of the upper and the lower lid that get a finer mesh.
const fine=[8,5],rings=9,crease=4

// Columns of vertices from a row of lashes outwards, across the rings around the eye.
// The row runs from corner to corner, and its two ends have no column. A column ends
// early where the rings do.
function columns(quads,row,depth){
  const around=new Map()
  for(let f=0;f<quads.length;f+=4)for(let k=0;k<4;k++){
    const v=quads[f+k]
    if(!around.has(v))around.set(v,[])
    around.get(v).push([quads[f+(k+1)%4],quads[f+(k+3)%4]])
  }
  const onRow=new Set(row)
  return row.slice(1,-1).map(v=>{
    // The neighbour behind the lashes lies nearest to the eyeball.
    const beside=[...new Set(around.get(v).flat())].filter(i=>!onRow.has(i)),line=[beside.reduce((a,b)=>depth(a)<depth(b)?a:b),v]
    while(line.length<=rings+1){
      const [back,at]=line.slice(-2),rows=around.get(at)
      if(rows.length!==4)break
      const near=new Set(rows.filter(pair=>pair.includes(back)).flat())
      line.push(rows.flat().find(i=>!near.has(i)))
    }
    return line.slice(1)
  })
}

// Writes values, in the units of the basis, over some vertices of one row of a basis
// kept in steps. A row they do not fit gets a larger step.
export function writeRow(steps,scales,row,size,ids,values){
  const old=scales[row],start=row*size
  let peak=0
  for(const v of values)peak=Math.max(peak,Math.abs(v))
  const scale=scales[row]=Math.max(old,peak/32767)
  if(scale>old)for(let k=start;k<start+size;k++)steps[k]=Math.round(steps[k]*old/scale)
  ids.forEach((i,n)=>{for(let c=0;c<3;c++)steps[start+3*i+c]=Math.round(values[3*n+c]/scale)})
}

// Changes data in place, because the bases are large. The result adds
//   lids   vertices to give a finer mesh,
//   lidColumns  the vertices of the left upper lid from the lashes up, from the nose outwards,
//   folds  those of them along its fold,
//   flesh  how far each vertex belongs to the pink flesh in the inner corner,
//   eyes   what a person's eyes add to the average ones: rows of [vertex, x, y, z] in millimetres.
export function openEyes(data){
  const {template,action,actionScales,actionNames,actionStart:start}=data
  const actionCount=action.length/3/actionNames.length,V=template.length/3,J=data.jointNames.length
  const inGroup=name=>new Set(groupVertices(data,name))
  const eyeballs=inGroup('eyes'),sockets=inGroup('eye_sockets')
  const raw=(p,i)=>[1000*p[3*i],1000*p[3*i+1]-1600,1000*p[3*i+2]]
  const lashes=lashLines.map(row=>columns(data.quads,row,i=>template[3*i+2]))
  const lids=new Set(),flesh=[],sides=[['left_eye',1,'l'],['right_eye',-1,'r']].map(([name,sign,tag])=>{
    const joint=data.jointNames.indexOf(name),flat=p=>[sign*p[0],p[1],p[2]],pair=i=>sign>0?i:data.mirror[i]
    const ids=[],own=new Map()
    for(let i=start;i<start+actionCount;i++){
      const p=flat(raw(template,i))
      if(nearEye(p)&&!eyeballs.has(i)){ids.push(i);own.set(i,p)}
    }
    const rows=lashes.map(lines=>lines.map(line=>line.map(pair)))
    rows.forEach((lines,lower)=>lines.forEach(line=>line.slice(0,fine[lower]).forEach(i=>lids.add(i))))
    for(const row of [...rims,...lashLines,...waterlines])for(const i of row)lids.add(pair(i))
    const inner=ids.flatMap(i=>{const w=sockets.has(i)?0:fleshShare(own.get(i));return w?[[i,w]]:[]})
    for(const [i,w] of inner){lids.add(i);flesh.push([i,w])}
    return {sign,tag,joint,flat,ids,own,rows,inner,centre:flat(raw(data.templateJoints,joint))}
  })

  // Where a form puts the skin around one eye.
  function place({ids,own,rows,inner},form){
    const carried=new Map(ids.map(i=>[i,form.carry(own.get(i))])),placed=new Map(carried)
    for(const [i,w] of inner)placed.set(i,form.flesh(carried.get(i),w))
    rows.forEach((lines,lower)=>lines.forEach((line,column)=>
      form[lower?'lowerLid':'upperLid'](line.map(i=>carried.get(i)),column).forEach((p,k)=>placed.set(line[k],p))))
    return {carried,placed}
  }

  const halves=sides.map(side=>{
    const {sign,tag,joint,flat,ids,own,rows,centre}=side,form=eyeForm(centre),{carried,placed}=place(side,form)
    const move=(a,i)=>{const k=3*(a*actionCount+i-start),s=1000*actionScales[a];return flat([s*action[k],s*action[k+1],s*action[k+2]])}
    const moved=(a,i)=>{const d=move(a,i);return form.carry(own.get(i).map((v,c)=>v+d[c]))}
    // The modelled upper lid unrolls as it comes down over the eye: how each of its
    // points leaves its place, for as far as the lashes of its column have come.
    const blink=actionNames.indexOf('eyes_closed_'+tag),unrolled=new Map()
    rows[0].forEach((line,column)=>{
      const shut=line.map(i=>moved(blink,i))
      form.shutUpper(shut,column).forEach((p,k)=>{
        const i=line[k]
        unrolled.set(i,{lash:line[0],by:p.map((v,c)=>v-shut[k][c]-placed.get(i)[c]+carried.get(i)[c])})
      })
    })
    const drop=(a,i)=>moved(a,i)[1]-carried.get(i)[1]
    const out=new Float32Array(3*ids.length)
    const rowsOfActions=actionNames.map((_,a)=>{
      const down=new Map(rows[0].map(([lash])=>[lash,clamp(drop(a,lash)/drop(blink,lash),0,1)]))
      ids.forEach((i,n)=>{
        const d=move(a,i),still=Math.abs(d[0])+Math.abs(d[1])+Math.abs(d[2])<.04,roll=unrolled.get(i)
        const to=still?carried.get(i):moved(a,i)
        flat(to.map((v,c)=>.001*(v-carried.get(i)[c]+(roll?down.get(roll.lash)*roll.by[c]:0)))).forEach((v,c)=>{out[3*n+c]=still&&!roll?.001*flat(d)[c]:v})
      })
      return out.slice()
    })
    // The components of shape and expression are small, so they follow the local stretch
    // of the map, relative to the motion of the eyeball.
    const step=.4,stretch=ids.map(i=>[0,1,2].map(axis=>{
      const [a,b]=[step,-step].map(by=>form.carry(own.get(i).map((v,c)=>c===axis?v+by:v)))
      return a.map((v,c)=>(v-b[c])/(2*step))
    }))
    const carryBasis=(steps,scales,joints)=>{
      for(let e=0;e<scales.length;e++){
        const s=scales[e],globe=joints?[0,1,2].map(c=>joints[3*(e*J+joint)+c]):[0,0,0]
        globe[0]*=sign
        let any=false
        ids.forEach((i,n)=>{
          const k=3*(e*V+i),d=[sign*s*steps[k]-globe[0],s*steps[k+1]-globe[1],s*steps[k+2]-globe[2]],m=stretch[n]
          any||=steps[k]!==0||steps[k+1]!==0||steps[k+2]!==0
          for(let c=0;c<3;c++)out[3*n+c]=(c?1:sign)*(globe[c]+m[0][c]*d[0]+m[1][c]*d[1]+m[2][c]*d[2])
        })
        if(any)writeRow(steps,scales,e,3*V,ids,out)
      }
    }
    return {...side,placed,rowsOfActions,carryBasis}
  })

  for(const {ids,flat,placed,rowsOfActions,carryBasis} of halves){
    carryBasis(data.identity,data.identityScales,data.identityJoints)
    carryBasis(data.expression,data.expressionScales)
    const block=ids.map(i=>i-start)
    rowsOfActions.forEach((row,a)=>writeRow(action,actionScales,a,3*actionCount,block,row))
    for(const i of ids)flat(placed.get(i)).forEach((v,c)=>{template[3*i+c]=.001*(v+(c===1?1600:0))})
  }
  const eyes=person=>halves.flatMap(side=>{
    const {placed}=place(side,eyeForm(side.centre,person))
    return side.ids.map(i=>[i,...side.flat(placed.get(i).map((v,c)=>v-side.placed.get(i)[c]))])
  })
  return {...data,lids,lidColumns:lashes[0],folds:lashes[0].slice(2,-2).map(line=>line[crease]),flesh,eyes}
}
