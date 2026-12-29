// Every render revision invalidates an in-flight result; never paint over a different frame.
export function frameGate(){
 let revision=0,closed=false
 return {
  invalidate:()=>++revision,
  begin:()=>{closed=false;return ++revision},
  current:id=>!closed&&id===revision,
  close:()=>{closed=true;++revision},
  finish:(id,release)=>{if(closed&&id!==revision)release()}
 }
}
export function syntheticPixels(bytes,intensity=.65){
 const out=new Uint8ClampedArray(bytes)
 for(let i=0;i<out.length;i+=4){
  out[i]=Math.round(out[i]*(1-.12*intensity)+20*intensity)
  out[i+1]=Math.round(out[i+1]*(1-.08*intensity)+10*intensity)
 }
 return out
}
export async function syntheticFrame(source,{intensity}={}){
 const canvas=document.createElement('canvas')
 canvas.width=source.width;canvas.height=source.height
 const context=canvas.getContext('2d',{alpha:false})
 context.drawImage(source,0,0)
 const data=context.getImageData(0,0,canvas.width,canvas.height)
 data.data.set(syntheticPixels(data.data,intensity))
 context.putImageData(data,0,0)
 return {canvas,width:canvas.width,height:canvas.height,blocks:0,dispatches:0,tensors:0,changedPixels:0,device:'Synthetic comparison (no neural model)',reused:false}
}
