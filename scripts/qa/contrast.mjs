// Measure the rendered text contrast and corner radius of every editor panel.
import {chromium} from './browser.mjs'
const port=process.argv[2]||3000
const browser=await chromium.launch({channel:'chrome'})
const tabs=['Presets','Body','Face','Eyes','Hair','Hands','Feet','Style','Clothing','Pose','Dynamics','Animation']
const failures=new Map()
const round='input[type=radio],.iris-pattern,.blend-pad,.busy,.groom-cursor,.toe-shape'
async function audit(page,where){
  const found=await page.evaluate(round=>{
    const canvas=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true})
    const parse=color=>{canvas.clearRect(0,0,1,1);canvas.fillStyle=color;canvas.fillRect(0,0,1,1);const [r,g,b,a]=canvas.getImageData(0,0,1,1).data;return [r,g,b,a/255]}
    const lum=c=>c.slice(0,3).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
    const mix=(top,under)=>[0,1,2].map(i=>top[i]*top[3]+under[i]*(1-top[3])).concat(1)
    const out=[]
    for(const el of document.body.querySelectorAll('*')){
      if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true})||el.closest('svg,canvas,.canvas-host'))continue
      const css=getComputedStyle(el)
      const name=el.tagName.toLowerCase()+(typeof el.className==='string'&&el.className?'.'+el.className.trim().replace(/\s+/g,'.'):'')
      if(parseFloat(css.borderTopLeftRadius)>0&&!el.closest(round))out.push('round '+name+' '+css.borderTopLeftRadius)
      const text=[...el.childNodes].some(n=>n.nodeType===3&&n.data.trim())||el.matches('input:not([type=range],[type=checkbox],[type=color])')
      if(!text||el.closest('label')?.control?.disabled||el.closest(':disabled,[aria-disabled=true],.muted'))continue
      const layers=[];let unknown=false,fade=1
      for(let up=el;up;up=up.parentElement){
        const style=getComputedStyle(up);fade*=+style.opacity
        if(style.backgroundImage.includes('url('))unknown=true
        const stops=style.backgroundImage.match(/rgba?\([^)]*\)/g)
        if(stops)layers.push(parse(stops[0]))
        const color=parse(style.backgroundColor)
        if(color[3])layers.push(color)
        if(color[3]===1||stops)break
      }
      if(unknown)continue
      const back=layers.reverse().reduce((under,top)=>mix(top,under),[6,19,27,1])
      const fore=parse(css.color);fore[3]*=fade
      const a=lum(mix(fore,back)),b=lum(back),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
      if(ratio<4.5)out.push('contrast '+ratio.toFixed(2)+' '+name+' “'+(el.textContent||el.value).trim().slice(0,28)+'”')
    }
    return out
  },round)
  for(const item of found)failures.set(item,where)
}
try{
  await Promise.all([0,1,2].map(async lane=>{
    const page=await browser.newPage({viewport:{width:1500,height:940}})
    page.setDefaultTimeout(8000)
    await page.goto('http://localhost:'+port+'/editor')
    await page.waitForFunction(()=>document.documentElement.dataset.ready==='true',null,{timeout:45000})
    if(!lane){
      const opened=async(where,open)=>{
        await open()
        await page.waitForTimeout(400)
        await audit(page,where)
        await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
        await page.locator('ui-menu').waitFor({state:'detached'})
      }
      await opened('File menu',()=>page.locator('.file-menu').click())
      await opened('Section menu',()=>page.locator('.library-entry[data-id=Body]').click({button:'right'}))
      await opened('Viewport menu',async()=>{
        await page.locator('.canvas-host').click({button:'right'})
        await page.getByRole('menuitem',{name:'Camera angle'}).hover()
      })
    }
    for(const tab of tabs.filter((_,i)=>i%3===lane)){
      await page.locator('.library-entry[data-id="'+tab+'"]').click()
      const subs=page.locator('.subtabs button:visible'),count=await subs.count()
      for(let i=0;i<Math.max(1,count);i++){
        if(count){await subs.nth(i).click();await page.waitForTimeout(350)}
        await page.evaluate(()=>{for(const d of document.querySelectorAll('.tool-panel details'))d.open=true})
        await page.waitForTimeout(150)
        await audit(page,tab+(count?' · '+await subs.nth(i).textContent():''))
      }
    }
  }))
}finally{await browser.close()}
for(const [item,where] of failures)console.log(where+' · '+item)
console.log(failures.size+' findings')
process.exitCode=failures.size?1:0
