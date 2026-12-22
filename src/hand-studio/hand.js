import * as T from 'three'

// A right hand modelled as a signed distance field around its joints, then meshed and skinned.
// Coordinates are millimetres from the wrist: +y to the fingertips, +z out of the back of the hand.
// Only the finished mesh is in metres.
// Joint positions follow the WebXR Input Profiles generic hand (see WebXR-LICENSE.md).
const digits=[
  {id:'thumb',joints:[[-28,36,-19.2],[-45,59.2,-34.3],[-66.9,83.1,-43.7],[-77.9,91.7,-48.9]],radii:[13.5,10.6,9,7.6],back:[-.62,.1,.78]},
  {id:'index',root:[-10.2,29.2,-7.1],joints:[[-23.6,88.5,-7.3],[-22,133.8,-10.6],[-20.7,157.9,-12.8],[-19.4,169.4,-12.2]],radii:[10.3,8.2,7.3,6.4]},
  {id:'middle',root:[-3.4,29.1,-6.1],joints:[[-1.7,91.6,-2.5],[2.6,138.1,-7],[5.7,165.4,-9.8],[7.3,177.4,-8.8]],radii:[10.6,8.5,7.6,6.8]},
  {id:'ring',root:[8.1,27,-6.1],joints:[[17.5,84.7,-6.5],[26.8,126.3,-10.9],[33.2,151.9,-14.2],[35.5,163.6,-14.9]],radii:[10,7.9,7.1,6.4]},
  {id:'pinky',root:[23,34.1,-9.4],joints:[[35.1,73.9,-13.7],[42.4,107.4,-18.1],[49,126.4,-21],[51.9,137.9,-21.8]],radii:[9,6.9,6.2,5.6]},
]
const {hypot,min,max,abs,exp,sqrt}=Math
const clamp=(x,a=0,b=1)=>min(b,max(a,x))
const mix=(a,b,t)=>a+(b-a)*t
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
const blend=(a,b,k)=>{const h=max(k-abs(a-b),0)/k;return min(a,b)-h*h*k*.25}

// Distance to a capsule whose radius runs from ra to rb.
function cone(x,y,z,a,b,ra,rb){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2]
  x-=a[0];y-=a[1];z-=a[2]
  const t=clamp((x*ux+y*uy+z*uz)/(ux*ux+uy*uy+uz*uz))
  x-=ux*t;y-=uy*t;z-=uz*t
  return sqrt(x*x+y*y+z*z)-mix(ra,rb,t)
}

for(const digit of digits){
  const {joints}=digit
  const [a,b]=joints.slice(-2).map(p=>new T.Vector3(...p))
  const along=b.clone().sub(a).normalize()
  digit.along=along
  digit.back=new T.Vector3(...digit.back??[0,0,1])
  digit.back.addScaledVector(along,-digit.back.dot(along)).normalize()
  digit.side=new T.Vector3().crossVectors(along,digit.back)
  digit.end=b.clone().addScaledVector(along,3.6).toArray()
  digit.pulp=[a.clone().lerp(b,.55),b.clone().addScaledVector(along,1)].map(p=>p.addScaledVector(digit.back,-2).toArray())
  // One straight capsule that encloses the whole digit.
  digit.reach=max(...joints.map(p=>cone(...p,joints[0],digit.end,0,0)))+digit.radii[0]+3
}

function digitField({joints:[a,b,c],radii:[r0,r1,r2,r3],end,pulp},x,y,z){
  let d=cone(x,y,z,a,b,r0,r1)
  d=blend(d,cone(x,y,z,b,c,r1,r2),1.6)
  d=blend(d,cone(x,y,z,c,end,r2,r3),1.6)
  return blend(d,cone(x,y,z,pulp[0],pulp[1],r2*.86,r3*.86),2.5)
}
const palmCones=[
  ...digits.slice(1).map(({root,joints:[knuckle],radii:[r]})=>[root,knuckle,13.5,r+.8,16]),
  [[-12,22,-11],[-26,44,-19],12.5,11.5,18],
  [[17,24,-11],[31,58,-16],11,9.5,16],
  // Extensor tendons fan out from the wrist to each knuckle.
  ...digits.slice(1).map(({joints:[k],radii:[r]},i)=>[[(i-1.4)*5,24,7],[k[0],k[1]-3,k[2]+r-2.1],1.6,2.2,7]),
]

function palmField(x,y,z){
  // The forearm and wrist are oval: wider across than deep.
  // Past the wrist the oval narrows until it ends out of sight inside the palm.
  const ry=mix(17.5,15.8,clamp((y+110)/110))-10*smooth(5,42,y),dx=(x-1)*.64,dz=z+1+4*smooth(0,40,y)
  let d=max(sqrt(dx*dx+dz*dz)-ry,y-42)
  for(const [a,b,ra,rb,k] of palmCones)d=blend(d,cone(x,y,z,a,b,ra,rb),k)
  return d
}

const near=new Float64Array(6)
function field(x,y,z){
  const palm=near[5]=palmField(x,y,z)
  let d=palm
  for(let i=0;i<5;i++){
    const digit=digits[i],bound=cone(x,y,z,digit.joints[0],digit.end,digit.reach,digit.reach)
    const finger=near[i]=bound>max(0,palm)+16?bound:digitField(digit,x,y,z)
    d=blend(d,blend(palm,finger,i?7:15),1.2)
  }
  return d
}
// Four samples at the corners of a tetrahedron.
function gradient(x,y,z,out,h=.35){
  const a=field(x+h,y-h,z-h),b=field(x-h,y-h,z+h),c=field(x-h,y+h,z-h),d=field(x+h,y+h,z+h)
  return out.set(a-b-c+d,c-a-b+d,b-a-c+d).multiplyScalar(.25/h)
}

const step=2,lo=[-94,-104,-66],size=[80,150,48]
// Naive surface nets over the zero level, with every vertex then pulled onto the exact surface.
function surface(){
  const [nx,ny,nz]=size,row=nx,layer=nx*ny
  const grid=new Float32Array(layer*nz),cells=new Int32Array(layer*nz).fill(-1)
  const at=(i,axis)=>lo[axis]+i*step,block=4,reach=block*step*sqrt(3)
  for(let k=0;k<nz;k+=block)for(let j=0;j<ny;j+=block)for(let i=0;i<nx;i+=block){
    const centre=field(at(i+2,0),at(j+2,1),at(k+2,2)),far=abs(centre)>reach
    for(let c=k;c<min(nz,k+block);c++)for(let b=j;b<min(ny,j+block);b++)for(let a=i;a<min(nx,i+block);a++)
      grid[a+b*row+c*layer]=far?centre:field(at(a,0),at(b,1),at(c,2))
  }
  const position=[],index=[],g=new T.Vector3()
  const corners=[0,1,row,row+1,layer,layer+1,layer+row,layer+row+1]
  for(let k=0;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
    const o=i+j*row+k*layer
    let x=0,y=0,z=0,n=0
    for(let p=0;p<8;p++)for(const bit of [1,2,4]){
      if(p&bit)continue
      const a=grid[o+corners[p]],b=grid[o+corners[p|bit]]
      if(a<0===b<0)continue
      const t=a/(a-b)
      x+=(p&1)+(bit===1?t:0);y+=(p>>1&1)+(bit===2?t:0);z+=(p>>2)+(bit===4?t:0);n++
    }
    if(!n)continue
    x=at(i+x/n,0);y=at(j+y/n,1);z=at(k+z/n,2)
    const s=clamp(field(x,y,z)/max(.2,gradient(x,y,z,g).lengthSq()),-step*.5,step*.5)
    x-=g.x*s;y-=g.y*s;z-=g.z*s
    cells[o]=position.length/3
    position.push(x,y,z)
  }
  for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){
    const o=i+j*row+k*layer,inside=grid[o]<0
    for(const [next,u,v] of [[1,row,layer],[row,layer,1],[layer,1,row]]){
      if(inside===grid[o+next]<0)continue
      const [a,b,c,d]=[cells[o],cells[o-u],cells[o-u-v],cells[o-v]]
      if(inside)index.push(a,b,c,a,c,d)
      else index.push(a,c,b,a,d,c)
    }
  }
  return {position,index}
}

// Bone 0 is the still palm. Each digit then has three bones, one per bending joint.
const boneOf=(digit,joint)=>1+digit*3+joint
const along=([x0,y0,z0],[x1,y1,z1],x,y,z)=>{
  const ux=x1-x0,uy=y1-y0,uz=z1-z0
  return ((x-x0)*ux+(y-y0)*uy+(z-z0)*uz)/sqrt(ux*ux+uy*uy+uz*uz)
}
const influence=new Float64Array(16)
function skin(x,y,z,indices,weights){
  influence.fill(0)
  field(x,y,z)
  for(let i=0;i<5;i++){
    const {joints}=digits[i]
    const s=along(joints[0],joints[1],x,y,z)
    // Neighbouring digits share skin at the web and nowhere past it.
    const share=exp(-max(0,near[i])/(i?mix(2.2,.25,smooth(4,22,s)):mix(5,.5,smooth(12,40,s))))
    const base=i?smooth(-9,11,s):smooth(-12,26,s)
    const middle=smooth(-6,6,along(joints[1],joints[2],x,y,z)),tip=smooth(-5,5,along(joints[2],joints[3],x,y,z))
    influence[0]+=share*(1-base)
    influence[boneOf(i,0)]+=share*base*(1-middle)
    influence[boneOf(i,1)]+=share*base*middle*(1-tip)
    influence[boneOf(i,2)]+=share*base*middle*tip
  }
  influence[0]+=exp(-max(0,near[5])/3)+1e-6
  const top=[...influence.keys()].sort((a,b)=>influence[b]-influence[a]).slice(0,4)
  const total=top.reduce((sum,b)=>sum+influence[b],0)
  for(const bone of top){indices.push(bone);weights.push(influence[bone]/total)}
}

// Vertex colours multiply the skin tone: pale palm, flushed knuckles and fingertips.
function tone(x,y,z,normal,out){
  const palm=smooth(.25,-.55,normal.z)*smooth(-20,25,y)
  let flush=0,crease=0
  for(const {joints,back} of digits)for(let j=0;j<4;j++){
    const [a,b,c]=joints[j],d=hypot(x-a,y-b,z-c)
    const dorsal=smooth(.1,.8,normal.dot(back))
    flush=max(flush,smooth(j===3?17:15,5,d)*(j===3?.8:dorsal))
    if(j===1||j===2)crease=max(crease,smooth(13,7,d)*dorsal)
  }
  const mottle=.02*Math.sin(x*.31+y*.17)*Math.sin(y*.23-z*.29)
  out.push(1+.1*palm+.05*flush-.05*crease+mottle,1+.13*palm-.09*flush-.11*crease+mottle,1+.13*palm-.08*flush-.12*crease+mottle)
}

// Nails are separate curved plates seated on each fingertip.
function nail(digit,i,data){
  const {joints,radii,along,back,side,end}=digit
  const rows=14,columns=12,start=data.position.length/3
  const base=new T.Vector3(...joints[2]).lerp(new T.Vector3(...end),.42),length=radii[3]*1.65
  const p=new T.Vector3(),dir=new T.Vector3()
  for(let r=0;r<=rows;r++)for(let c=0;c<=columns;c++){
    const v=r/rows*2-1,u=c/columns*2-1
    const taper=v<0?sqrt(1-.72*v*v*v*v):sqrt(1-.5*v**6)
    const angle=u*taper*.98
    dir.copy(back).multiplyScalar(Math.cos(angle)).addScaledVector(side,Math.sin(angle))
    p.copy(base).addScaledVector(along,length*(v+1)*.5)
    let t=radii[3]*.4
    for(let n=0;n<14;n++)t-=field(p.x+dir.x*t,p.y+dir.y*t,p.z+dir.z*t)*.9
    const edge=max(abs(u),v<0?-v:0)
    p.addScaledVector(dir,t+mix(.5,.12,smooth(.8,1,edge)))
    data.position.push(p.x,p.y,p.z)
    gradient(p.x,p.y,p.z,dir).normalize()
    data.normal.push(dir.x,dir.y,dir.z)
    data.skinIndex.push(boneOf(i,2),0,0,0);data.skinWeight.push(1,0,0,0)
    const lunula=smooth(-.45,-.75,v+u*u*.35)*.1,free=smooth(.78,.9,v+u*u*.08)*.2
    data.color.push(1.42+lunula+free,1.45+lunula*1.6+free*1.7,1.5+lunula*1.6+free*1.7)
  }
  const wide=columns+1
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
    const a=start+r*wide+c
    data.index.push(a,a+1,a+wide+1,a,a+wide+1,a+wide)
  }
}

export function createHand(material){
  const {position,index}=surface()
  const data={position,index,normal:[],color:[],skinIndex:[],skinWeight:[]},n=new T.Vector3()
  for(let i=0,count=position.length;i<count;i+=3){
    const [x,y,z]=position.slice(i,i+3)
    gradient(x,y,z,n).normalize()
    data.normal.push(n.x,n.y,n.z)
    tone(x,y,z,n,data.color)
    skin(x,y,z,data.skinIndex,data.skinWeight)
  }
  digits.forEach((digit,i)=>nail(digit,i,data))

  const geometry=new T.BufferGeometry()
  geometry.setIndex(data.index)
  geometry.setAttribute('position',new T.Float32BufferAttribute(position.map(v=>v*.001),3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(data.normal,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(data.color,3))
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(data.skinIndex,4))
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(data.skinWeight,4))

  const palm=new T.Bone(),bones=[palm],joints={}
  for(const {id,joints:points} of digits){
    let parent=palm,origin=[0,0,0]
    joints[id]=points.slice(0,3).map(point=>{
      const bone=new T.Bone()
      bone.position.fromArray(point.map((v,k)=>(v-origin[k])*.001))
      parent.add(bone);bones.push(bone)
      parent=bone;origin=point
      return bone
    })
  }
  const mesh=new T.SkinnedMesh(geometry,material)
  mesh.add(palm)
  mesh.bind(new T.Skeleton(bones))
  mesh.frustumCulled=false
  return {mesh,joints}
}
