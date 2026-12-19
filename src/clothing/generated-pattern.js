// Original procedural drafting; no third-party models, reference uploads or AI calls.
export function resizeGeneratedPattern(pattern,width=100,length=100){
  const result=structuredClone(pattern)
  const scale=(n)=>Math.max(.85,Math.min(1.2,Number.isFinite(n)?n/100:1))
  const w=scale(width),l=scale(length)
  for(const panel of result.panels){
    const x=panel.points.reduce((sum,p)=>sum+p.x,0)/panel.points.length
    const y=Math.min(...panel.points.map(p=>p.y))
    for(const p of panel.points){
      p.x=x+(p.x-x)*w;p.y=y+(p.y-y)*l
      if(Number.isFinite(p.cx)&&Number.isFinite(p.cy)){p.cx=x+(p.cx-x)*w;p.cy=y+(p.cy-y)*l}
    }
  }
  return result
}
