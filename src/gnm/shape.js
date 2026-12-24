// Body and face controls in measurable units over GNM's unnamed identity
// components. Set measurements are solved together for the least unusual
// shape; unset ones follow their natural correlation.
import {groupVertices} from './format.js'
import {addBasis,addJoints,shapeGnm} from './model.js'

const body=[
  ['height','Height','Body','cm',145,205],
  ['weight','Weight','Body','kg',42,120],
  ['chest','Chest girth','Upper Torso','cm',72,128],
  ['waist','Waist girth','Lower Torso','cm',56,125],
  ['hips','Hip girth','Lower Torso','cm',76,130],
  ['shoulders','Shoulder width','Upper Torso','cm',27,42],
  ['torso','Torso length','Upper Torso','cm',42,64],
  ['neck','Neck girth','Upper Torso','cm',27,48],
  ['legLength','Leg length','Legs','cm',66,100],
  ['thigh','Thigh girth','Legs','cm',40,75],
  ['calf','Calf girth','Legs','cm',27,50],
  ['footLength','Foot length','Legs','cm',21,31],
  ['armLength','Arm length','Arms','cm',44,66],
  ['upperArm','Upper arm girth','Arms','cm',21,44],
  ['handLength','Hand length','Arms','cm',15,23]
]
const face=[
  ['headHeight','Head height','Face measurements','cm',20,27],
  ['faceWidth','Face width','Face measurements','cm',12,17],
  ['jawWidth','Jaw width','Face measurements','cm',9,15],
  ['noseWidth','Nose width','Face measurements','cm',2.8,5.6],
  ['noseDepth','Nose projection','Face measurements','cm',1.2,3.8],
  ['eyeSpacing','Eye spacing','Face measurements','cm',5.2,7.2],
  ['mouthWidth','Mouth width','Face measurements','cm',5,8.4],
  ['chin','Chin projection','Face measurements','cm',8,13]
]

export function createShaper(data){
  const names=data.identityNames,V=data.template.length/3
  const joint=name=>data.jointNames.indexOf(name)
  const group=name=>groupVertices(data,name,0)
  const t=data.template
  const skin=group('skin_exterior')
  // Vertices that follow mostly the named control joints.
  function follows(list){
    const set=new Set(list.map(joint))
    return skin.filter(v=>{
      let w=0
      for(let k=data.skinOffsets[v];k<data.skinOffsets[v+1];k++)
        if(set.has(data.controlJoints[data.skinJoints[k]]))w+=data.skinWeights[k]
      return w>.6
    })
  }
  // An angular loop of surface points at a height, for tape measures.
  function ring(vertices,y,cx,cz,slab=.012,parts=28){
    const bins=Array.from({length:parts},()=>null)
    for(const v of vertices){
      const dy=Math.abs(t[3*v+1]-y)
      if(dy>slab)continue
      const k=Math.floor((Math.atan2(t[3*v+2]-cz,t[3*v]-cx)/(2*Math.PI)+.5)*parts)%parts
      if(bins[k]===null||dy<Math.abs(t[3*bins[k]+1]-y))bins[k]=v
    }
    return bins.filter(v=>v!==null)
  }
  function perimeter(loop,p){
    let sum=0
    for(let i=0;i<loop.length;i++){
      const a=3*loop[i],b=3*loop[(i+1)%loop.length]
      sum+=Math.hypot(p[a]-p[b],p[a+1]-p[b+1],p[a+2]-p[b+2])
    }
    return sum*100
  }
  const at=(j,name)=>{const i=3*joint(name);return [j[i],j[i+1],j[i+2]]}
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])*100
  const T=name=>at(data.templateJoints,name)
  const torso=follows(['hips','spine_1','spine_2','spine_3','left_shoulder','right_shoulder','left_leg','right_leg','neck'])
  const leg=follows(['left_leg','left_knee']),arm=follows(['left_arm','left_elbow']),neckSkin=follows(['neck','head','spine_3'])
  const hipY=T('left_leg')[1],kneeY=T('left_knee')[1],neckY=T('neck')[1]
  const loops={
    chest:ring(torso,T('spine_3')[1]+.04,0,0),
    waist:ring(torso,T('spine_1')[1]+.02,0,0),
    hips:ring(torso,hipY-.02,0,0),
    thigh:ring(leg,hipY-.14,T('left_leg')[0]+.01,.01,.014,18),
    calf:ring(leg,kneeY-.11,T('left_knee')[0],-.02,.014,18),
    neck:ring(neckSkin,neckY+.05,0,.02,.012,20)
  }
  // Clothes sit where the torso is narrowest, above the waist control.
  const waistline=Array.from({length:16},(_,i)=>ring(torso,T('spine_1')[1]+.04+.01*i,0,0))
    .reduce((a,b)=>perimeter(b,t)<perimeter(a,t)?b:a)
  // The upper arm lies diagonally, so measure it around the bone instead.
  const shoulder=T('left_arm'),elbow=T('left_elbow')
  const axis=elbow.map((v,i)=>v-shoulder[i]),length=Math.hypot(...axis)
  axis.forEach((v,i)=>axis[i]=v/length)
  {
    const u=[axis[1],-axis[0],0],un=Math.hypot(...u)
    u.forEach((v,i)=>u[i]=v/un)
    const w=[axis[1]*u[2]-axis[2]*u[1],axis[2]*u[0]-axis[0]*u[2],axis[0]*u[1]-axis[1]*u[0]]
    const bins=Array(16).fill(null),off=Array(16).fill(1)
    for(const v of arm){
      const d=[0,1,2].map(c=>t[3*v+c]-shoulder[c])
      const along=Math.abs(d.reduce((s,x,c)=>s+x*axis[c],0)-.5*length)
      if(along>.014)continue
      const k=Math.floor((Math.atan2(d.reduce((s,x,c)=>s+x*w[c],0),d.reduce((s,x,c)=>s+x*u[c],0))/(2*Math.PI)+.5)*16)%16
      if(along<off[k]){bins[k]=v;off[k]=along}
    }
    loops.upperArm=bins.filter(v=>v!==null)
  }
  const pick=(list,score)=>list.reduce((best,v)=>score(v)>score(best)?v:best,list[0])
  const soles=group('feet_bases')
  const crown=pick(skin,v=>t[3*v+1])
  const leftFoot=follows(['left_foot','left_toe_base'])
  const heel=pick(leftFoot,v=>-t[3*v+2]),toe=pick(leftFoot,v=>t[3*v+2])
  const hand=group('left_hand')
  const wrist=T('left_hand')
  const fingertip=pick(hand,v=>Math.hypot(t[3*v]-wrist[0],t[3*v+1]-wrist[1],t[3*v+2]-wrist[2]))
  const nose=group('nose_region'),chin=group('chin_region'),lips=[...group('upper_lip'),...group('lower_lip')]
  const tip=pick(nose,v=>t[3*v+2]),chinTip=pick(chin,v=>-t[3*v+1]),chinFront=pick(chin,v=>t[3*v+2])
  const corner=sign=>pick(lips,v=>sign*t[3*v])
  const wing=sign=>pick(nose.filter(v=>t[3*v+1]<t[3*tip+1]+.004),v=>sign*t[3*v])
  const parotid=sign=>pick(group(sign>0?'left_parotid_region':'right_parotid_region'),v=>sign*t[3*v])
  const temple=sign=>pick(group(sign>0?'left_temple_region':'right_temple_region'),v=>sign*t[3*v])
  const jaw=sign=>{
    const y=t[3*chinTip+1]+.025
    return pick(skin.filter(v=>Math.abs(t[3*v+1]-y)<.006&&t[3*v+2]>.04),v=>sign*t[3*v])
  }
  const sides={left:wing(1),right:wing(-1),ml:corner(1),mr:corner(-1),pl:parotid(1),pr:parotid(-1),
    tl:temple(1),tr:temple(-1),jl:jaw(1),jr:jaw(-1)}
  const span=(p,a,b)=>Math.abs(p[3*a]-p[3*b])*100
  function volume(p){
    let sum=0
    const f=data.triangles
    for(let i=0;i<f.length;i+=3){
      const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
      sum+=p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c])
    }
    return Math.abs(sum/6)
  }
  const soleY=p=>soles.reduce((n,v)=>n+p[3*v+1],0)/soles.length
  const measure={
    height:p=>(p[3*crown+1]-soleY(p))*100,
    weight:p=>volume(p)*1000,
    ...Object.fromEntries(Object.entries(loops).map(([id,loop])=>[id,p=>perimeter(loop,p)])),
    shoulders:(p,j)=>distance(at(j,'left_arm'),at(j,'right_arm')),
    torso:(p,j)=>distance(at(j,'hips'),at(j,'neck')),
    legLength:(p,j)=>(j[3*joint('left_leg')+1]-soleY(p))*100,
    footLength:p=>Math.abs(p[3*toe+2]-p[3*heel+2])*100,
    armLength:(p,j)=>distance(at(j,'left_arm'),at(j,'left_elbow'))+distance(at(j,'left_elbow'),at(j,'left_hand')),
    handLength:(p,j)=>{const w=at(j,'left_hand');return distance(w,[p[3*fingertip],p[3*fingertip+1],p[3*fingertip+2]])},
    headHeight:p=>(p[3*crown+1]-p[3*chinTip+1])*100,
    faceWidth:p=>span(p,sides.tl,sides.tr),
    jawWidth:p=>span(p,sides.jl,sides.jr),
    noseWidth:p=>span(p,sides.left,sides.right),
    noseDepth:p=>(p[3*tip+2]-(p[3*sides.left+2]+p[3*sides.right+2])/2)*100,
    eyeSpacing:(p,j)=>distance(at(j,'left_eye'),at(j,'right_eye')),
    mouthWidth:p=>span(p,sides.ml,sides.mr),
    chin:(p,j)=>(p[3*chinFront+2]-j[3*joint('head')+2])*100
  }

  // Solve variables: body and hand components, correlated bone lengths and
  // face components. Each is a unit-variance direction of the published model.
  const indices=prefix=>names.flatMap((n,i)=>n.startsWith(prefix)?[i]:[])
  const bones=indices('skel_'),mapping=data.skeletalMapping,m=bones.length
  if(mapping.length!==m*m)throw Error('Unexpected GNM skeleton mapping')
  const direction=(i,c)=>{
    const out=new Float32Array(names.length)
    if(i>=0)out[i]=1
    else for(let r=0;r<m;r++)out[bones[r]]=mapping[c*m+r]
    return out
  }
  const bodyVariables=[...indices('body_'),...indices('hand_')].map(i=>direction(i))
  // Correlated bone lengths: coefficients = z @ mapping over the first components.
  for(let c=0;c<m;c++)bodyVariables.push(direction(-1,c))
  const faceVariables=indices('face_').map(i=>direction(i))
  const neutral=shapeGnm(data,new Float32Array(names.length))
  const all=[...body,...face]
  const base=Object.fromEntries(all.map(([id])=>[id,measure[id](neutral.positions,neutral.joints)]))
  const jacobians=new Map()
  function jacobian(variables,key){
    if(jacobians.has(key))return jacobians.get(key)
    const list=key==='body'?body:face
    const rows=list.map(()=>new Float64Array(variables.length))
    const p=new Float32Array(3*V),j=new Float32Array(data.templateJoints.length)
    for(const [n,w] of variables.entries()){
      p.set(data.template);j.set(data.templateJoints)
      addBasis(p,data.identity,data.identityScales,w)
      addJoints(j,data.identityJoints,w)
      for(const [r,[id]] of list.entries())rows[r][n]=measure[id](p,j)-base[id]
    }
    jacobians.set(key,rows)
    return rows
  }
  // Minimum-norm solution of the constrained rows, lightly regularized.
  function solve(rows,deltas){
    const scaled=rows.map(row=>Math.hypot(...row)||1)
    const n=rows.length
    const A=Array.from({length:n},(_,i)=>Float64Array.from({length:n},(_,j)=>{
      let s=0
      for(let k=0;k<rows[i].length;k++)s+=rows[i][k]*rows[j][k]
      return s/(scaled[i]*scaled[j])+(i===j?2e-3:0)
    }))
    const b=deltas.map((d,i)=>d/scaled[i])
    for(let c=0;c<n;c++)for(let r=c+1;r<n;r++){
      const f=A[r][c]/A[c][c]
      for(let k=c;k<n;k++)A[r][k]-=f*A[c][k]
      b[r]-=f*b[c]
    }
    const x=new Float64Array(n)
    for(let r=n-1;r>=0;r--){
      let s=b[r]
      for(let k=r+1;k<n;k++)s-=A[r][k]*x[k]
      x[r]=s/A[r][r]
    }
    return Float64Array.from({length:rows[0].length},(_,k)=>rows.reduce((s,row,i)=>s+row[k]/scaled[i]*x[i],0))
  }

  const componentControls=[
    ...indices('face_').map(i=>({id:'i:'+names[i],group:'Face components',page:'Shape',index:i})),
    ...data.expressionNames.map((name,i)=>({id:'e:'+name,page:'Expression',group:'Expression · '+name.replace(/_?\d+$/,'').replaceAll('_',' '),expression:i}))
  ]
  const label=name=>name.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())
  const control=([id,text,groupName,unit,min,max])=>({id,label:text,group:groupName,unit,min,max,step:.1,metric:unit==='cm',default:base[id]})
  const controls=[
    ...body.map(control),...face.map(row=>({...control(row),area:'Face',page:'Shape'})),
    ...componentControls.map(c=>({id:c.id,label:label(c.id.slice(2)),group:c.group,area:'Face',page:c.page,unit:'σ',min:-3,max:3,step:.05,default:0}))
  ]

  // Control values to published identity and expression coefficients.
  function coefficients(values={}){
    const identity=new Float32Array(names.length),expression=new Float32Array(data.expressionNames.length)
    for(const c of componentControls){
      const v=values[c.id]
      if(!Number.isFinite(v)||!v)continue
      if(c.index!==undefined)identity[c.index]+=v
      else expression[c.expression]+=v
    }
    for(const [list,variables,key] of [[body,bodyVariables,'body'],[face,faceVariables,'face']]){
      const set=list.flatMap(([id],r)=>Number.isFinite(values[id])?[[id,r]]:[])
      if(!set.length)continue
      const rows=jacobian(variables,key)
      const x=solve(set.map(([,r])=>rows[r]),set.map(([id])=>values[id]-base[id]))
      for(const [k,w] of variables.entries())for(let i=0;i<identity.length;i++)if(w[i])identity[i]+=x[k]*w[i]
    }
    return {identity,expression}
  }
  // Reported values: measurements of the shape and the authored amounts.
  function values(shaped,authored={}){
    const out=Object.fromEntries(controls.map(c=>[c.id,authored[c.id]??c.default]))
    for(const [id] of all)out[id]=measure[id](shaped.positions,shaped.joints)
    // The numbers that the garments know these measurements by.
    return Object.assign(out,{0:out.height,1:out.chest,4:perimeter(waistline,shaped.positions),7:out.hips})
  }
  // The height is taken from the ground up.
  const tapes={height:{type:'Axis',ids:[crown]},
    ...Object.fromEntries(Object.entries(loops).map(([id,loop])=>[id,{type:'Loop',ids:[...loop,loop[0]]}]))}
  return {controls,tapes,waistline,coefficients,values}
}
