// Vertical elastic foundations for a folded leg (metres, newtons).
// Rasterise opposing *triangles*, not vertex pairs: tessellation must not
// change the supported load. Lower and upper layers act in series.
const clamp=t=>Math.min(1,Math.max(0,t))
const fade=t=>{t=clamp(t);return t*t*(3-2*t)}
const pitch=.003
const calfSpread=1.17,thighSpread=1.48

function raster(grid,faces,field,lower,w,h,far){
  field.fill(lower?-Infinity:Infinity)
  far?.fill(lower?Infinity:-Infinity)
  for(let k=0;k<faces.length;k+=3){
    const a=faces[k],b=faces[k+1],c=faces[k+2]
    const y=grid[a+2],v=grid[b+2],s=grid[c+2]
    if(y<0&&v<0&&s<0||y>h-1&&v>h-1&&s>h-1)continue
    const x=grid[a],u=grid[b],r=grid[c]
    if(x<0&&u<0&&r<0||x>w-1&&u>w-1&&r>w-1)continue
    // After clipping, the high limits are nonnegative, so integer
    // truncation selects the last grid centre on each axis.
    const x0=Math.ceil(Math.max(0,Math.min(x,u,r)))|0,x1=Math.min(w-1,Math.max(x,u,r))|0
    const y0=Math.ceil(Math.max(0,Math.min(y,v,s)))|0,y1=Math.min(h-1,Math.max(y,v,s))|0
    const dx=u-x,dy=v-y,ex=r-x,ey=s-y,det=dx*ey-ex*dy
    if(x0>x1||y0>y1||Math.abs(det)<1e-9)continue
    const heightA=grid[a+1],db=grid[b+1]-heightA,dc=grid[c+1]-heightA
    // Share two barycentric products down each column. Keep face order
    // and both divisions unchanged at the coverage threshold.
    for(let i=x0;i<=x1;i++){
      const alongY=(i-x)*ey,alongV=(i-x)*dy
      for(let j=y0;j<=y1;j++){
        const l=(alongY-(j-y)*ex)/det
        const m=((j-y)*dx-alongV)/det
        // One rejection branch for the three independent coverage tests.
        if((l< -1e-6)|(m< -1e-6)|(l+m>1.000001))continue
        const height=heightA+l*db+m*dc
        const q=j*w+i
        if(lower){
          if(height>field[q])field[q]=height
          if(far&&height<far[q])far[q]=height
        }else{
          if(height<field[q])field[q]=height
          if(far&&height>far[q])far[q]=height
        }
      }
    }
  }
}

// The two faces meeting at the knee are a continuous skin, not an
// additional support. Fade in contact behind that fold.
function kneelPatch(lower,upper,w,h,length,compliance,braced,padding,stiffness){
  const rows=[]
  let calf=0,heel=0,area=0,depth=0
  for(let j=0;j<h;j++){
    const t=(j+.5)*pitch/length
    const gate=fade((t-.08)/.09),rear=fade((t-.82)/.12)
    // Bracing is independent of the fitted calf width. This illustrative
    // doubling of calf stiffness changes neither thigh nor heel material.
    // The fibular head and calcaneus leave less compressible cover
    // than the belly. Shift indentation to the opposing soft tissue.
    const belly=.26+.74*fade((t-.17)/.13)
    // An extra passive layer in series yields even if the muscle braces.
    // Do not soften the bony heel with the calf control.
    const tissue=(1-rear)*belly*((braced?.25:.50)+.28*padding),top=.58
    let force=0,plane=0,center=0,max=0,near=-Infinity,index,crest=-Infinity,xx=0
    if(gate)for(let i=0;i<w;i++){
      const q=j*w+i,d=lower[q]-upper[q]
      if(d>near){near=d;index=q}
      if(d<=0)continue
      // The thin pad at the heel bottoms out faster than the calf belly.
      // Local give matters most at first touch. The deeper support takes
      // over progressively; a soft setting cannot collapse the whole shin.
      const k=1+(stiffness-1)/(1+(d/.016)**2)
      const bottom=tissue/k+rear*.08
      const pressure=240000*d*(1+12*d)*(1+2.4*rear)/((bottom+top)*compliance)
      const load=pressure*pitch*pitch*gate
      force+=load
      xx+=load*((i+.5)*pitch)**2
      const level=lower[q]-d*bottom/(bottom+top)
      plane+=load*level
      crest=Math.max(crest,level)
      center+=load*(i+.5)*pitch
      max=Math.max(max,d)
      area+=pitch*pitch
    }
    calf+=force*(1-rear)
    heel+=force*rear
    depth=Math.max(depth,max)
    // Initial contact at the steep fold or heel can fit between grid
    // samples. Extend the sheet, but never count the tolerance band
    // as a force or contact area.
    const guard=t<.23||t>.88?Math.max(0,pitch+near):0
    // For a parabolic pressure strip the variance is half-width²/5.
    // Resolve the standard deviation to at least one grid pitch.
    const span=force?Math.sqrt(5*Math.max(pitch*pitch,xx/force-(center/force)**2)):0
    rows.push({span,force,guard,crest,plane:force?plane/force:guard?(lower[index]+upper[index])/2:0,
      center:force?center/force:guard?(index%w+.5)*pitch:0,max,rear,slip:0})
  }
  return {calf,heel,area,depth,rows}
}

// Estimate how much of each projected section the separator would
// remove. Expand across the leg instead of simply erasing that volume.
function stretch(skin,far,row,w,r,dir){
  const {plane:y,center}=r
  let whole=0,lost=0,rim=0
  const start=row*w,end=start+w,axis=center/pitch
  for(let q=start;q<end;q++){
    if(!Number.isFinite(skin[q]))continue
    const width=dir*(far[q]-skin[q]),indent=dir*(y-skin[q])
    // Outward length of the strip reaching the separator. Integrate
    // fractional cover across the rounded join, not the last hit index.
    const edge=q-start+1-axis
    if(edge>0)rim+=Math.min(1,edge)*pitch*fade(.5+indent/(4*pitch))
    whole+=width
    lost+=Math.min(width,Math.max(0,indent))
  }
  // The rounded calf join returns part of the loss. Use the mean
  // of the full and clipped areas. The heel keeps full compensation.
  const gain=fade(r.max/pitch)*Math.min(.55,lost/Math.max(.001,whole-(1+r.rear)*lost/2))
  r.slip-=dir*rim*(1+(dir>0?thighSpread:calfSpread)*gain)
  return gain
}

// One shared separator through the pressure centroids. Smooth along
// the fold and continue the response beyond both ends of a contact.
function sheet(rows){
  const n=rows.length,out=[]
  let heel=0,load=0,rim=-Infinity
  for(const r of rows){
    heel+=r.force*r.rear*r.plane
    load+=r.force*r.rear
    if(r.rear>.9&&r.force)rim=Math.max(rim,r.crest)
  }
  for(let j=0;j<n;j++){
    let w=0,y=0,x=0,d=0,depth=0,rear=0,calf=0,thigh=0,slip=0,edge=0,span=0
    for(let i=Math.max(0,j-8);i<=Math.min(n-1,j+8);i++){
      const r=rows[i],weight=1-Math.abs(j-i)/9
      if(!r.force&&!r.guard)continue
      // Only physical load contributes a span. Guard rays preserve
      // the separator but should not suddenly switch on shear.
      const gap=r.guard||r.max
      const bearing=weight*fade(r.max/pitch)
      // Bring a new guide into the average over 1/8 cell, before
      // full-width load transfer. A binary weight moves its neighbours
      // even when its own indentation is still zero.
      const guide=fade(8*gap/pitch)
      const k=r.guard?weight*guide:bearing+(weight-bearing)*r.rear*guide
      span+=bearing*r.span
      w+=k;y+=k*r.plane;x+=k*r.center;rear+=k*r.rear
      // Carry the separator across a half-face beyond last load.
      edge=Math.max(edge,fade(1.5*k+bearing*(1-r.rear)))
      if(r.force){calf+=weight*r.calf;thigh+=weight*r.thigh;slip+=bearing*r.slip}
      d+=k*gap;depth=Math.max(depth,k*gap)
    }
    if(!w){out.push(null);continue}
    const strength=load?rear/w:0
    // Don't let averaging the sloping sole flatten the bony heel.
    out.push({span:span/w,y:strength?y/w+(Math.max(rim-.002,heel/load)-y/w)*strength:y/w,x:x/w,
      depth:Math.min(d/w,depth),rear:rear/w,edge,slip:slip/9,spread:[calf/9,thigh/9]})
  }
  // A chord of the separator on a coarse face can cross the opposite
  // bank. Leave the midpoint error of a six-pitch half-chord
  // (18 mm) as extra clearance on its concave side only.
  for(let j=0;j<n;j++){
    const r=out[j],a=out[j-6],b=out[j+6]
    if(r)r.curve=a&&b?((a.y+b.y)*.5-r.y)*a.edge*b.edge:0
  }
  return out
}

// Suppress heel relief in the last grid pitch before contact. The
// load-weighted separator can jump when the first row takes weight;
// sample the facing skin directly and fade to zero at empty cells.
const relief=d=>d>=pitch?0:d<=0?1:fade(1-d/pitch)
function reliefRow(upper,w,i,s,y,j){
  if(j<0||j*w>=upper.length)return 0
  const q=j*w+i
  const a=i<0?0:relief(upper[q]-y)
  const b=i+1>=w?0:relief(upper[q+1]-y)
  return a+(b-a)*s
}

function reliefMask(upper,w,x,y,j,t){
  const i=Math.floor(x),s=x-i
  return (1-t)*reliefRow(upper,w,i,s,y,j)+t*reliefRow(upper,w,i,s,y,j+1)
}

function compress(p,vertices,sign,z,patch,seatMask,upper,w,length){
  const line=sheet(patch.rows)
  const peak=[0,0]
  for(let part=0;part<2;part++){
    const direction=part?1:-1
    for(const k of vertices[part]){
      const behind=z-p[k+2],u=behind/pitch-.5,j=Math.floor(u),t=u-j
      if(!part&&seatMask){
        const col=sign*p[k]/pitch-.5
        if(col>=-1&&col<w)seatMask[k/3]=reliefMask(upper,w,col,p[k+1],j,t)
      }
      // A partial boundary row still affects the relief mask above,
      // but interpolation of the pressure sheet needs two rows.
      if(j<0||j+1>=line.length)continue
      const a=line[j],b=line[j+1]
      if(!a||!b)continue
      const y=a.y+(b.y-a.y)*t,x=a.x+(b.x-a.x)*t
      const depth=a.depth+(b.depth-a.depth)*t
      const dx=sign*p[k]-x,dist=(p[k+1]-y)*direction
      const rear=a.rear+(b.rear-a.rear)*t
      const activation=(a.edge+(b.edge-a.edge)*t)*(1-rear*fade((Math.abs(dx)-.043)/.04))
      const radius=Math.max(.0001,Math.min(.008,depth*.2))
      // Rounded join at the sides, almost flat at the interface.
      const dent=Math.max(0,-dist)+radius*Math.log1p(Math.exp(-Math.abs(dist)/radius))
      let movement=Math.min(depth*2.4,dent+Math.min(.00045,depth)*fade(1-dist/.006))*activation
      // Reclaim the rounded join only inside the loaded pressure strip.
      // One continuous normal map for both banks; anchored at the common
      // skin of the hinge and outside the calf.
      const curve=a.curve+(b.curve-a.curve)*t
      const room=dist+movement-.00015-Math.max(0,-direction*curve)
      const span=a.span+(b.span-a.span)*t
      if(span>0&&depth>0&&rear<1){
        const support=fade(span/pitch),along=behind/length
        if(room>0){
          const bearing=fade((span+depth-Math.abs(dx))/depth)
          const release=fade(1-room/Math.min(.09*length,depth))
          const hinge=fade((along-.14)/.16)
          movement-=.95*room*release*bearing*support*hinge*(1-rear)*fade(depth/(4*pitch))
        }
        // The hinge has one continuous skin. Let the thigh rim
        // follow slightly less of the plane there, so the last
        // layer does not fold over itself. Taper over the guard band.
        if(part&&along<.23)movement*=1-.05*support*fade((.23-along)/.15)*fade(Math.abs(dx)/(span+pitch))
      }
      p[k+1]=Math.max(0,p[k+1]+direction*movement)
      peak[part]=Math.max(peak[part],movement)
      let gain=a.spread[part]+(b.spread[part]-a.spread[part])*t
      // The outer thigh spreads less freely under load. It can
      // follow a wider calf outwards, never past the spread limit.
      // Use the sine of the slip angle: slip/span would be unbounded
      // when two rounded surfaces first touch.
      if(part&&dx>0&&depth>0){
        const slip=Math.max(0,a.slip+(b.slip-a.slip)*t)
        const reach=Math.sqrt(span*span+slip*slip+pitch*pitch)
        const shear=slip/reach
        const coupling=(1-rear)*fade(depth/.05)
        // The loaded strip sets the depth of shear transfer. A
        // broad, shallow contact still entrains the outer cover.
        const roll=fade(1-dist/reach)
        gain+=coupling*fade(dx/(.6*span+pitch))*(Math.min(.55,2*gain/3+.6*roll*shear)-gain)
      }
      // The distal cortex and the front of the thigh should not flare
      // with the soft tissue; compensate for the tapered displacement.
      const lateral=fade(1-Math.max(0,dist-.018)/(part?.149:.095))*(1-.65*rear)*(part?thighSpread:calfSpread)
      p[k]+=sign*lateral*gain*dx*fade(Math.abs(p[k])/.06)
    }
  }
  patch.lowerPeak=peak[0];patch.upperPeak=peak[1]
}

export function bindKneel(body,rest,side){
  const sign=side==='l'?1:-1
  const padding=rest.calfPadding?.[side==='l'?0:1]??0
  const joint=name=>3*body.jointNames.indexOf(name+'_'+side)
  const knee=joint('calf'),ankle=joint('foot'),hip=joint('thigh')
  const {anchor,triangles}=body,base=rest.positions
  const segments=new Int8Array(base.length/3),ids=new Int32Array(segments.length)
  const faces=[[],[]],vertices=[[],[]],sites=[]
  for(let k=0;k<base.length;k+=3){
    if(Math.abs(anchor[k])>.25||anchor[k+1]>1.09||sign*base[k]<-.025)continue
    const part=base[k+1]>rest.joints[knee+1]?1:0
    segments[k/3]=1+part
    ids[k/3]=3*sites.length
    sites.push(k)
    if(sign*base[k]>0)vertices[part].push(k)
  }
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2],n=segments[a]
    if(n&&n===segments[b]&&n===segments[c])faces[n-1].push(3*a,3*b,3*c)
  }
  const grid=new Float64Array(3*sites.length)
  for(const f of faces)for(let i=0;i<f.length;i++)f[i]=ids[f[i]/3]
  const length=Math.hypot(rest.joints[knee+1]-rest.joints[ankle+1],rest.joints[knee+2]-rest.joints[ankle+2])
  const w=Math.ceil((Math.abs(rest.joints[hip])+length*.55)/pitch),h=Math.ceil(1.28*length/pitch)
  const lower=new Float32Array(w*h),upper=new Float32Array(w*h)
  const shin=new Float32Array(w*h),quad=new Float32Array(w*h)
  return function contact({positions:p,joints,seatMask},compliance=1,apply=false,braced=false,stiffness=1){
    const z=joints[knee+2]
    for(let i=0;i<sites.length;i++){
      const k=sites[i]
      grid[3*i]=sign*p[k]/pitch-.5
      grid[3*i+1]=p[k+1]
      grid[3*i+2]=(z-p[k+2])/pitch-.5
    }
    raster(grid,faces[0],lower,true,w,h,apply?shin:null)
    raster(grid,faces[1],upper,false,w,h,apply?quad:null)
    const patch=kneelPatch(lower,upper,w,h,length,compliance,braced,padding,stiffness)
    if(apply){
      for(const [j,r] of patch.rows.entries())if(r.force){
        // A tilted strip can already cross its mean plane at first
        // touch. Bring in lateral spread over one cell of indentation.
        r.calf=stretch(lower,shin,j,w,r,-1)
        r.thigh=stretch(upper,quad,j,w,r,1)
      }
      compress(p,vertices,sign,z,patch,seatMask,upper,w,length)
    }
    return patch
  }
}
