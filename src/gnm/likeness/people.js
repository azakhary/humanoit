// How people differ: ways a head varies, each a move of what person.js stores and one
// standard deviation long, and the middle of every sex and region along them. Within a
// group the ways are independent. See services/gnm-people.mjs.
import {pointCount,shapeCount} from './person.js'

const stored=shapeCount+3*pointCount

export function readPeople({ways,groups}){
  const count=ways.length/stored,middles=Array.from({length:groups.length/count},(_,g)=>groups.subarray(g*count,(g+1)*count))
  // What the person at a place along the ways stores.
  function at(place){
    const out=new Float64Array(stored)
    place.forEach((v,k)=>{if(v)for(let i=0,row=k*stored;i<stored;i++)out[i]+=v*ways[row+i]})
    return {shape:out.subarray(0,shapeCount),points:out.subarray(shapeCount)}
  }
  // How far a place is from what people of some groups are like, as twice a negative
  // logarithm, and the middle of those groups, each by the likelihood that it is theirs.
  function strangeness(place,kin=middles){
    const far=kin.map(m=>m.reduce((s,v,k)=>s+(place[k]-v)**2,0)),least=Math.min(...far),share=far.map(d=>Math.exp((least-d)/2))
    const sum=share.reduce((s,v)=>s+v,0),middle=new Float64Array(count)
    kin.forEach((m,g)=>m.forEach((v,k)=>{middle[k]+=share[g]/sum*v}))
    return {cost:least-2*Math.log(sum/kin.length),middle}
  }
  // How each way moves some vertices, told by what every stored number does to them.
  function fields({count:n,shape,reach}){
    return Array.from({length:count},(_,k)=>{
      const out=new Float64Array(3*n),row=ways.subarray(k*stored,(k+1)*stored)
      shape.forEach((d,s)=>{const w=row[s];if(w)for(let i=0;i<out.length;i++)out[i]+=w*d[i]})
      reach.forEach((list,p)=>{const d=row.subarray(shapeCount+3*p);for(const [i,w] of list)for(let c=0;c<3;c++)out[3*i+c]+=w*d[c]})
      return out
    })
  }
  const half=middles.length/2
  return {count,middles,sexes:[middles.slice(0,half),middles.slice(half)],at,strangeness,fields}
}

// What a person stores who stands at a place among people and leaves it in ways of their own.
export function personAt(people,{place,own,eyes}){
  const {shape,points}=people.at(place)
  return {shape,eyes,points:points.map((v,k)=>v+own[k])}
}

// Standard normal numbers that follow from a seed.
export function normal(seed){
  let state=seed*2654435761>>>0
  const random=()=>{
    state=state+0x6d2b79f5>>>0
    let t=Math.imul(state^state>>>15,1|state)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
  return ()=>Math.sqrt(-2*Math.log(1-random()))*Math.cos(2*Math.PI*random())
}
