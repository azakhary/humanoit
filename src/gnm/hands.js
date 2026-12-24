// How a GNM hand answers the shared finger controls. Those are offsets from a
// resting hand and were set on a hand with other proportions. GNM's template
// holds the fingers straight, its thumb is longer and its finger roots sit
// further apart, so the same degrees neither reach the palm nor bring the
// fingers together. Measured by skin contact on the neutral body.
import {controlsFor} from '../extremities/controls.js'
import {smooth} from '../math/mesh.js'

// Degrees at MCP, PIP and DIP. curl is the resting hand, fist the further
// flexion that lays the fingertip on the palm, shared the common degrees that
// ask for it. gather is the sideways lean of a finger bent that far.
const response={
  index:{curl:[15,12,7],fist:[49.5,89,47.5],shared:[45.5,73.5,54.5],gather:-14},
  middle:{curl:[17,14,8],fist:[54.5,80.5,45],shared:[45,66.5,58],gather:-2},
  ring:{curl:[19,15,9],fist:[59.5,78.5,44],shared:[42,61.5,55.5],gather:10.5},
  pinky:{curl:[21,16,9],fist:[57.5,76,44],shared:[42.5,66.5,55],gather:18}
}
// Added thumb angles: across the closed fingers, on the middle finger beside
// a pointing index, and against the index pad. The index opens to meet it.
const thumb={
  closed:[[9.9,-11.6,-2.1],[0,0,19.3],[0,0,16.7]],
  beside:[[-12.5,-1,10],[0,0,15],[0,0,26]],
  pinched:[[3.5,-6,0],[0,0,6],[0,0,12.5]]
}
const indexPinched=[[-1.5,0,-9],[0,0,-6.5],[0,0,-6.5]]

// A finger that has reached the palm stops there.
const closed=t=>t<.92?t:1-.08*Math.exp((.92-t)/.08)

// Turns the angles that the shared controls and the user ask for into those of
// a GNM hand. hold tells how the bends of a body pose give way to them, by joint:
// turn, open and bend are the shares that fade of its sideways turn, its
// extension and its flexion. rest and stop are the flexion of a resting and of
// a closed finger.
export function handAngles(settings,asked={},manual={}){
  const angles={...asked},hold={}
  const add=(name,x,y,z)=>{
    const [a,b,c]=angles[name]??[0,0,0]
    angles[name]=[a+x,b+y,c+z]
  }
  for(const [side,tag] of [['left','_l'],['right','_r']]){
    const bent={}
    for(const [finger,{curl,fist,shared,gather}] of Object.entries(response)){
      let open=0
      const flex=fist.map((limit,k)=>{
        const name=finger+'_0'+(k+1)+tag,turn=asked[name]?.[2]??0,ask=Math.max(0,turn)
        const bend=closed(ask/shared[k])
        open=Math.max(open,2.4*Math.abs(turn)/shared[k])
        add(name,0,0,curl[k]+limit*bend-ask)
        return bend
      })
      add(finger+'_01'+tag,0,gather*flex[0],0)
      bent[finger]=.4*flex[0]+.6*flex[1]
      const turn=Math.min(1,bent[finger])
      hold[finger+'_metacarpal'+tag]={turn,open:turn,bend:turn}
      for(const [k,limit] of fist.entries())
        hold[finger+'_0'+(k+1)+tag]={turn,open:Math.min(1,open),bend:0,rest:curl[k],stop:curl[k]+limit}
    }
    const c=settings?controlsFor(settings,side,'pose'):null
    if(!c)continue
    const {index,middle}=bent
    const poses=[
      [thumb.closed,smooth(.7,.97,middle)*smooth(.45,.9,index)*Math.min(1,Math.max(c.opposition/90,c.grip/100))],
      [thumb.beside,smooth(.35,.65,middle-index)*smooth(0,35,c.opposition)],
      [thumb.pinched,c.pinch/100]
    ]
    // A pinch is one meeting point, so the pose keeps no say over the index.
    if(c.pinch)for(const [k,turn] of indexPinched.entries()){
      const name='index_0'+(k+1)+tag
      add(name,...turn.map(v=>v*c.pinch/100))
      hold[name].bend=c.pinch/100
    }
    for(const [pose,share] of poses)if(share){
      for(const [k,[x,y,z]] of pose.entries()){
        const name='thumb_0'+(k+1)+tag
        add(name,share*x,share*y,share*z)
        if(share>(hold[name]?.turn??0))hold[name]={turn:share,open:share,bend:share}
      }
    }
  }
  // A dragged joint has to follow the pointer one to one.
  for(const [name,[x,y,z]] of Object.entries(manual))add(name,x,y,z)
  return {angles,hold,manual}
}

// A body pose may bend the fingers itself. That part of the pose d, in radians
// and nine channels per joint, gives way to the controls, so that a grip closes
// alike in every pose. More of a grip never opens a finger: a pose that already
// bends it is only kept from bending it past the fist.
export function yieldFingers(d,jointNames,{angles,hold,manual}){
  const rad=Math.PI/180
  for(const [name,{turn,open,bend,rest,stop}] of Object.entries(hold)){
    const k=9*jointNames.indexOf(name)+3
    const own=[0,1,2].map(c=>d[k+c]-rad*(angles[name]?.[c]??0))
    d[k]-=turn*own[0];d[k+1]-=turn*own[1]
    const kept=own[2]*(1-(own[2]<0?open:bend))
    d[k+2]+=kept-own[2]
    if(stop===undefined||kept<=0)continue
    const controls=(angles[name]?.[2]??0)-(manual[name]?.[2]??0)
    d[k+2]-=Math.max(0,Math.min(kept-rad*(stop-controls),rad*(controls-rest)))
  }
}
