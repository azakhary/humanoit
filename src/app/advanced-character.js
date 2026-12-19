import {div,button,info,note,section,slider,select,row,h,attr} from './ui.js'
import {proportions,editProportions} from '../epic/proportions.js'
import {skinControls} from '../skin/parameters.js'
import {bodyRecipes,ageRecipes,bodyKeys,skinKeys,cleanRecipe} from './advanced-recipes.js'
const storageKey='character-creator.advanced-recipes.v1'
function recipes(){
  try{const v=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(v)?v.filter(r=>typeof r?.name==='string'&&r.name.length<=60&&r.data).slice(0,40):[]}catch{return []}
}
function saveRecipes(rows){localStorage.setItem(storageKey,JSON.stringify(rows))}
export function advancedCharacter(ctx){
  const root=div('pad'), editable=!ctx.fixed, athletic=!!ctx.runtime.athletic
  const stop=()=>{if(ctx.motion.active||ctx.motion.dynamic)ctx.motion.stop()}
  function apply(input){
    const r=cleanRecipe(input,proportions,skinControls)
    stop()
    ctx.edit(s=>{
      if(editable&&Object.keys(r.body).length)Object.assign(editProportions(s.detail),r.body)
      if(editable&&athletic&&r.muscle!==undefined)s.detail.muscleDefinition=r.muscle
      if(Object.keys(r.skin).length){Object.assign(s.look,r.skin);s.look.shade='studio'}
    },'commit',{panel:true})
  }
  const link=(label,tab,sub,ico='SlidersHorizontal')=>button(label,()=>ctx.switchTab(tab,false,sub),ico,'secondary fill')
  root.append(info('Advanced Character Studio · Apply relative body shapes and skin finishes. Save a project before large edits; Undo restores the previous state.'))
  root.append(section(ctx,'Male base mesh & custom character',[
    info('The update includes Male-Starter.obj, an original, unrigged adult male mannequin. Extract the update and choose the file from its Assets folder. Use it as a reference for the existing custom mesh fitter or edit it in Blender.'),
    button('Fit male base / custom OBJ or GLB',()=>{stop();ctx.customMesh()},'FolderOpen','primary fill'),
    note('Fitting transfers shape to the installed Creator topology. It does not install a native male rig, facial topology or male-specific materials. Review the fit before committing.')
  ],true))
  if(editable){
    const rows=proportions.filter(c=>bodyKeys.includes(c.id)).map(c=>{
      const read=s=>s.detail.proportions?.[c.id]??0
      return slider(ctx,c,()=>read(ctx.s),(v,p)=>ctx.edit(s=>{editProportions(s.detail)[c.id]=v},p),{saved:read})
    })
    root.append(section(ctx,'Body archetypes',[
      info('Recipes replace the listed relative proportions only. Other sculpting, identity and measurement settings are preserved.'),
      ...Object.entries(bodyRecipes).map(([name,body])=>button(name,()=>apply({body}),'PersonStanding','secondary fill')),
      ...rows,athletic?slider(ctx,{id:'muscleDefinition',label:'Muscle definition',min:0,max:100,step:1,unit:'%'},()=>ctx.s.detail.muscleDefinition??0,(v,p)=>ctx.edit(s=>{s.detail.muscleDefinition=v},p,{definition:true}),{saved:s=>s.detail.muscleDefinition??0}):div('',info('Muscle definition requires the existing optional Athletic shape package.'),button('Open Packages',()=>ctx.preferences('packages'),'Download','secondary fill')),
      link('All body proportions','Body','Params'),link('Local sculpting','Body','Sculpt','Brush')
    ],true))
  }else root.append(note('This body is fixed. Body recipes are unavailable; skin recipes and import remain available.'))
  const skinRead=(s,c)=>Number.isFinite(s.look[c.id])?s.look[c.id]:c.default
  root.append(section(ctx,'Age appearance & skin detail',[
    info('Age recipes change surface appearance, not skeletal age or wrinkle geometry. They work best with the realistic Studio material.'),
    ...Object.entries(ageRecipes).map(([name,skin])=>button(name,()=>apply({skin}),'UserRound','secondary fill')),
    ...skinControls.filter(c=>skinKeys.includes(c.id)).map(c=>slider(ctx,c,()=>skinRead(ctx.s,c),(v,p)=>{
      const live=ctx.s.look.shade==='studio'&&!ctx.motion.active&&!ctx.motion.dynamic
      ctx.edit(s=>{s.look[c.id]=v;s.look.shade='studio';if(live){ctx.stage.figure.surface.update(s.look);ctx.stage.render()}},p,{scene:!live})
    },{saved:s=>skinRead(s,c),tip:c.tip})),
    link('Full skin editor','Style','Skin','Palette'),link('Makeup','Style','Makeup','Brush'),link('Texture maps / custom markings','Style','Textures','Image')
  ],true))
  root.append(section(ctx,'Face & eye tools',[
    link('Facial shape','Face','Shape','ScanFace'),link('Face sculpting','Face','Sculpt','Brush'),link('Facial expressions','Face','Expression','Smile'),link('Iris and eye color','Eyes','Iris','Eye'),link('Eye optics','Eyes','Optics','Eye'),link('Hair Studio','Hair','Hairstyle','Scissors')
  ]))
  const items=recipes(),selected=ctx.advancedRecipeIndex??'0'
  const name=attr(h('input'),{type:'text',maxlength:60,placeholder:'Recipe name','aria-label':'Recipe name'})
  const save=()=>{
    const label=name.value.trim();if(!label)return ctx.notify('Enter a recipe name.',true)
    const data=cleanRecipe({body:editable?Object.fromEntries(bodyKeys.map(k=>[k,ctx.s.detail.proportions?.[k]??0])):{},skin:Object.fromEntries(skinControls.filter(c=>skinKeys.includes(c.id)).map(c=>[c.id,skinRead(ctx.s,c)])),...(editable&&athletic?{muscle:ctx.s.detail.muscleDefinition??0}:{})},proportions,skinControls)
    try{const next=[{name:label,data},...recipes().filter(r=>r.name!==label)].slice(0,40);saveRecipes(next);ctx.advancedRecipeIndex='0';ctx.panel(true);ctx.notify('Recipe saved in this browser.')}catch(e){ctx.notify(e.message,true)}
  }
  const chosen=()=>items[Number(ctx.advancedRecipeIndex??0)]??items[0]
  root.append(section(ctx,'Custom recipes',[
    info('Stores only the controls on this page in this browser, not mesh assets, face identity, clothing or a complete project.'),
    row('Name',name),button('Save current recipe',save,'Save','secondary fill'),
    items.length?row('Saved recipes',select('Saved recipes',items.map((r,i)=>[String(i),r.name]),items[Number(selected)]?selected:'0',v=>{ctx.advancedRecipeIndex=v})):info('No custom recipes saved yet.'),
    items.length&&button('Apply selected recipe',()=>{const r=chosen();if(r)apply(r.data)},'Check','primary fill'),
    items.length&&button('Delete selected recipe',()=>{const r=chosen();if(!r)return;try{saveRecipes(recipes().filter(v=>v.name!==r.name));ctx.advancedRecipeIndex='0';ctx.panel(true)}catch(e){ctx.notify(e.message,true)}},'Trash2','secondary fill')
  ],true))
  return root
}
