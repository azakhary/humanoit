import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {bindCalfLoad} from '../../src/dynamics/calf-load.js'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' vs '+y)

test('a loaded ray stays on its side of the foot through roll and yaw',()=>{
  const up=new Vector3(0,1,0),forward=new Vector3(0,0,1)
  for(const side of [0,1])for(const edge of [-1,1]){
    const sign=side?-1:1,x=-sign*edge*.012
    const origin=new Vector3(0,.075,0)
    const rest={joints:[...origin,0,.035,.14],rotations:[0,0,0,1]}
    const body={anchor:[x-.005,0,.095,x+.005,0,.095,x,0,.11],triangles:[0,1,2]}
    const basis={length:.4,flexion:0,pitch:Math.atan2(.04,.14),out:new Vector3(sign,0,0)}
    const leg={basis,ids:{foot:0,ball:1},map:[0,1,2],layout:{},section:()=>[0,0,.075,.05]}
    const solve=bindCalfLoad(body,rest,leg,side)
    for(const roll of [0,.12,.26]){
      const turn=new Quaternion().setFromAxisAngle(up,sign*.7)
      const q=turn.clone().multiply(new Quaternion().setFromAxisAngle(forward,sign*edge*roll))
      const ankle=new Vector3(sign*.1,.075*Math.cos(roll)+.017*Math.sin(roll),.2)
      const posed=(p,k)=>new Vector3().fromArray(p,k).sub(origin).applyQuaternion(q).add(ankle)
      const ball=posed(rest.joints,3)
      const frame={rotations:q.toArray(),joints:[...ankle,...ball],
        positions:[0,3,6].flatMap(k=>posed(body.anchor,k).toArray())}
      const space={ankle,knee:ankle.clone().addScaledVector(up,.4),out:basis.out.clone().applyQuaternion(turn),
        pitch:Math.asin((ankle.y-ball.y)/ankle.distanceTo(ball)),flexion:0}
      const pose={space,load:side?.6:1.4}
      const {arm,medialArm,force,balance}=solve(frame,pose,[1,1,1],{time:0})
      // Vertical load loses leverage, but the material pressure centre
      // remains 12 mm from the midline even a few mm above the floor.
      near(arm,.1*Math.cos(roll))
      near(medialArm,edge*.012)
      // All three vertices lie within 3 mm, so the height fallback
      // must also give them equal weight when no pressure was sampled.
      near(solve(frame,pose,[0,0,0],{time:0}).medialArm,edge*.012)
      // Bias toward the vertex at x - 5 mm. Height must use the same
      // pressure weights as X and Z, not the unweighted triangle centre.
      const biased=solve(frame,pose,[1,.5,.5],{time:0})
      near(biased.medialArm,edge*.012+sign*.00125)
      near(biased.arm,.09875*Math.cos(roll))
      near(biased.balance.ankleLoad.moment-balance.ankleLoad.moment,(biased.arm-arm)*force)
    }
  }
})
