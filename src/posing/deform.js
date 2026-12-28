// Both the authored pose and the body solver blend affine joint
// transforms. Keep the original sparse order and all twelve coefficients:
// nonuniform scale higher in the hierarchy can introduce shear.
// Input and output may alias; each vertex reads just its own triple.
function affine(m,j,x,y,z){
  return m[j]*x+m[j+4]*y+m[j+8]*z+m[j+12]
}

export function bindDeform(joints){
  const matrices=joints.map(m=>m.elements)
  return function deform({offsets,jointIds,weights},src,out){
    for(let i=0,k=0;k<src.length;){
      const first=offsets[i],stop=offsets[i+1]
      // Stream adjacent one-influence rows even across different joints.
      // Keep their actual weights and the initial addition for signed zero.
      if(first+1===stop){
        let h=first
        do{
          const m=matrices[jointIds[h]]
          const x=src[k],y=src[k+1],z=src[k+2],f=weights[h]
          out[k]=0+f*affine(m,0,x,y,z)
          out[k+1]=0+f*affine(m,1,x,y,z)
          out[k+2]=0+f*affine(m,2,x,y,z)
          k+=3;h++;i++
        }while(k<src.length&&offsets[i+1]===h+1)
        continue
      }
      const x=src[k],y=src[k+1],z=src[k+2]
      let u=0,v=0,w=0
      // Every remaining nonempty row has at least two influences.
      if(first<stop){
        const a=matrices[jointIds[first]],b=matrices[jointIds[first+1]]
        const f=weights[first],g=weights[first+1]
        u=0+f*affine(a,0,x,y,z)+g*affine(b,0,x,y,z)
        v=0+f*affine(a,1,x,y,z)+g*affine(b,1,x,y,z)
        w=0+f*affine(a,2,x,y,z)+g*affine(b,2,x,y,z)
        for(let h=first+2;h<stop;h++){
          const m=matrices[jointIds[h]],weight=weights[h]
          u+=weight*affine(m,0,x,y,z)
          v+=weight*affine(m,1,x,y,z)
          w+=weight*affine(m,2,x,y,z)
        }
      }
      out[k]=u;out[k+1]=v;out[k+2]=w
      i++;k+=3
    }
  }
}
