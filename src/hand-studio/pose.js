import {digitControls,fingers} from '../extremities/controls.js'

const controls=new Map(digitControls.map(c=>[c.id,c]))
const fields=id=>id==='thumb'?['Base','Mcp','Ip','Spread']:['Mcp','Pip','Dip','Spread']
const labels=['Base joint','Middle joint','Tip joint','Spread']
const presets=[
  [[6,10,7,-10],[11,14,7,-4],[14,17,9,-2],[17,21,11,2],[20,24,14,5]],
  [[1,4,2,10],[2,3,2,10],[2,3,2,3],[3,4,2,-3],[4,5,3,-10]],
  [[15,30,23,-21],[39,54,29,-9],[43,57,32,-3],[46,58,33,3],[47,57,34,10]]
].map(pose=>Object.fromEntries(fingers.flatMap((id,i)=>fields(id).map((suffix,j)=>[id+suffix,pose[i][j]]))))

export function poseEditor(skin,current,changed){
  const tones=skin.previousElementSibling
  const toolbar=document.createElement('div')
  toolbar.className='hs-tabs'
  const joints=document.createElement('div')
  joints.className='hs-controls'
  const select=document.createElement('select')
  select.className='hs-digit'
  select.setAttribute('aria-label','Finger')
  fingers.forEach((id,i)=>select.add(new Option(['Thumb','Index','Middle','Ring','Little'][i],id)))
  select.value='index'
  joints.append(select)
  const sliders=labels.map(label=>{
    const row=document.createElement('label'),input=document.createElement('input'),output=document.createElement('output')
    input.type='range'
    input.setAttribute('aria-label',label)
    row.append(label,input,output)
    input.oninput=()=>{
      current().right.digits[input.name]=input.valueAsNumber
      changed()
    }
    joints.append(row)
    return {input,output}
  })
  function refresh(preset){
    fields(select.value).forEach((suffix,i)=>{
      const {input,output}=sliders[i]
      const {id,min,max,step}=controls.get(select.value+suffix)
      const angle=preset.right.digits[id]??0
      Object.assign(input,{name:id,min,max,step,value:angle})
      output.value=Math.round(angle)+'°'
    })
  }
  select.onchange=()=>refresh(current())
  function show(fingerMode){
    skin.hidden=tones.hidden=fingerMode
    joints.hidden=!fingerMode
    toolbar.firstChild.setAttribute('aria-pressed',String(!fingerMode))
    toolbar.lastChild.setAttribute('aria-pressed',String(fingerMode))
  }
  for(const text of ['Skin','Fingers']){
    const button=document.createElement('button')
    button.textContent=text
    button.onclick=()=>show(text==='Fingers')
    toolbar.append(button)
  }
  tones.before(toolbar)
  skin.after(joints)
  show(false)
  return {refresh,
    setPose:(preset,i)=>Object.assign(preset.right.digits,presets[i]),
    matches:(preset,i)=>Object.entries(presets[i]).every(([id,v])=>preset.right.digits[id]===v)
  }
}
