// The regions of the face tools on the GNM head. Every skin vertex shares
// itself among the regions near it and the shares add up to one, so a moved region
// carries its neighbours smoothly. Positions are in the reference frame of chart.js.
import {smooth} from '../../math/mesh.js'

// Softly divided surroundings: a few points inside each region and how far
// it reaches into its neighbours.
const ground=[
  ['skullTop',22,[0,98,25],[0,88,65],[40,88,20]],
  ['skullBack',22,[0,35,-78],[0,70,-62],[0,-5,-70],[40,20,-60]],
  ['skullSide',20,[72,45,20],[70,20,0],[66,55,55],[66,20,58]],
  ['forheadTop',16,[0,58,112],[30,60,102],[0,72,104],[44,66,84]],
  ['forhead',11,[14,26,116],[34,28,110],[52,24,96]],
  ['cheekbone',13,[56,-14,94],[68,-14,72],[44,-16,103]],
  ['cheek',14,[42,-46,105],[56,-44,86],[34,-60,107]],
  ['jawSide',14,[53,-80,56],[50,-88,72],[62,-60,48]],
  ['jaw',12,[0,-111,86],[20,-108,88],[36,-100,78]],
  ['chin',10,[0,-94,117],[12,-96,113]],
  ['neck',18,[0,-130,62],[45,-122,30],[50,-100,-5],[0,-70,-52],[36,-75,-45],[0,-175,60],[70,-165,10],[0,-130,-45]]
]
// Features with a border of their own, laid over the ground in this order:
// rounds of a centre, half axes, and where the hold ends relative to them. The ear has
// a softer round of its own for the lobe, which leans forward and grows into the cheek.
const features=[
  ['mouth',[[0,-63,118],[33,21,32],.6,1.5]],
  ['nose',[[0,-20,126],[24,27,32],.62,1.4]],
  ['eye',[[32,7,103],[21.5,14.5,22],.62,1.62]],
  ['ear',[[80,-18,8],[17,38,29],.78,1.4],[[71,-47,21],[16,16,17],.4,1.7]]
]
const paired=new Set(['skullSide','forhead','cheekbone','cheek','jawSide','eye','ear'])
const names=name=>name==='jawSide'?['jaw_L','jaw_R']:paired.has(name)?[name+'_L',name+'_R']:[name]
export const regionNames=[...ground,...features].flatMap(([name])=>names(name))

// position gives a skin vertex in millimetres, inside its place in a cavity, if
// any: 'mouth' behind the lips, or the socket of an eye.
export function regionShares(position,inside){
  const [px,y,z]=position,x=Math.abs(px),left=smooth(-9,9,px)
  const shares=new Map()
  const share=(name,w)=>{
    const [l,r]=names(name)
    if(!r)return shares.set(l,w)
    shares.set(l,w*left);shares.set(r,w*(1-left))
  }
  if(inside){share(inside,1);return shares}
  let total=0
  const near=ground.map(([name,reach,...seeds])=>{
    const w=seeds.reduce((sum,[a,b,c])=>sum+Math.exp(-((x-a)**2+(y-b)**2+(z-c)**2)/(2*reach*reach)),1e-12)
    total+=w
    return [name,w]
  })
  let rest=1
  for(const [name,...rounds] of features.slice().reverse()){
    const held=rounds.map(([centre,axes,from,to])=>1-smooth(from,to,Math.hypot(...[x,y,z].map((v,c)=>(v-centre[c])/axes[c]))))
    const hold=rest*Math.max(...held)
    share(name,hold)
    rest-=hold
  }
  for(const [name,w] of near)share(name,rest*w/total)
  return shares
}
