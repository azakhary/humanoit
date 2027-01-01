import {isGroundedProjection,roomMinimumHeight} from '../studio/room-geometry.js'
import {editRoomDialog} from './room-editor.js'
import {relevelRoom} from '../studio/room-photo.js'
import {sceneAction,traceSpan} from '../studio/scene-timing.js'
import {nixiePicker} from './nixie/picker.jsx'
import {button,div,info,section,h,attr,select,row,slider,toggle,download} from './ui.js'
import {importBackground,listBackgrounds,setBackground,readSceneDefaults,storeCalibration,saveSceneToLibrary} from './background-library.js'
import {backgroundKind,readBackground,environmentIntensityLimit,lightingResolutions,lightingResolution,shadowResolutions} from '../studio/background-settings.js'
import {readBackgroundFov,setBackgroundFov} from './background-camera.js'
import {currentQuality} from '../studio/quality.js'
import {sceneLightingMode} from './scene-light.js'
import {reflectionCacheControls} from './reflection-cache-controls.js'

function chooseFiles(accept='.jpg,.jpeg,.png,.hdr,.exr,.json',multiple=true){
  return new Promise(resolve=>{
    const input=attr(h('input'),{type:'file',accept,...(multiple?{multiple:''}:{})})
    input.onchange=()=>resolve([...input.files])
    input.oncancel=()=>resolve([])
    input.click()
  })
}
function sceneNameDialog(initial){
  const dialog=attr(h('dialog','window'),{'aria-label':'Save to Scene Library'})
  const field=attr(h('input','pg-field-input'),{type:'text','aria-label':'Scene name',maxlength:120,required:true,spellcheck:'false'})
  field.value=initial.replace(/\.hdr$/i,'').slice(0,120)
  const save=button('Save',null,'Save','primary')
  save.type='submit'
  const form=h('form','stack',row('Scene name',field),div('modal-bottom',button('Cancel',()=>dialog.close(),'','secondary'),save))
  form.onsubmit=e=>{e.preventDefault();if(field.value.trim())dialog.close(field.value.trim())}
  dialog.append(div('modal-top',h('h2','','Save to Scene Library')),div('modal-main',form))
  document.body.append(dialog)
  return new Promise(resolve=>{
    dialog.onclose=()=>{resolve(dialog.returnValue||null);dialog.remove()}
    dialog.showModal();field.select()
  })
}
export function backgroundPanel(ctx){
  const current=readBackground(ctx.s),library=div('stack')
  const apply=args=>{
    // New panoramas picked in Background mode start with environmental
    // light on. Explicit recall and edits to the current map retain their
    // authored settings. Reject an async selection after a mode switch.
    const enable=args.mode==='panorama'&&args.id!==current.id
    const guard=()=>{if(sceneLightingMode(ctx.s.look)!=='Background')throw Error('Return to Background before selecting a scene.')}
    return setBackground(ctx,{...args,...(enable?{lighting:true}:{})},{guard,calibration:readSceneDefaults}).catch(e=>ctx.error(e))
  }
  const refresh=()=>listBackgrounds().then(items=>{
    if(!library.isConnected)return
    const options=[['preset','Studio preset'],['solid','Solid color'],...items.map(a=>[a.id,a.name+' · '+backgroundKind(a.format)])]
    if(current.asset&&!items.some(a=>a.id===current.id))options.push([current.id,current.asset.name])
    const selected=current.id??current.mode
    library.replaceChildren(row('Background',select('Scene background',options,selected,id=>{
      if(id==='preset'||id==='solid')return apply(id==='solid'?{mode:id,color:'#181818'}:{mode:id})
      const asset=items.find(a=>a.id===id)??current.asset
      if(asset)return apply({mode:backgroundKind(asset.format),id:asset.id})
    })))
  }).catch(e=>{library.replaceChildren(info(e.message))})
  refresh()
  const load=button('Import backgrounds',async()=>{
    const files=await chooseFiles()
    if(!files.length)return
    const project=ctx.s,stage=ctx.stage
    const result=await ctx.task('Importing scene backgrounds…',async()=>{
      const imported=[],failures=[],calibrated=new Set()
      const sidecars=files.filter(file=>/\.json$/i.test(file.name))
      for(const file of files){
        if(sidecars.includes(file))continue
        try{imported.push(await importBackground(file,stage.renderer.capabilities.maxTextureSize,{adopt:(asset,item)=>stage.background.adoptDecoded?.(asset,item)}))}
        catch(e){failures.push(file.name+': '+e.message)}
      }
      // Match by verified content ID, never merely by a similar filename.
      for(const file of sidecars){
        try{
          if(file.size>16384)throw Error('Calibration JSON exceeds 16 KiB.')
          const raw=JSON.parse(await file.text())
          const asset=imported.find(a=>a.id===raw?.id)
          if(!asset)throw Error('Select the matching HDR/EXR together with its calibration JSON.')
          await storeCalibration(asset,raw)
          calibrated.add(asset.id)
        }catch(e){failures.push(file.name+': '+e.message)}
      }
      return {imported,failures,calibrated}
    })
    if(!result)return
    if(ctx.s!==project||ctx.stage!==stage)return
    const {imported,failures,calibrated}=result
    if(imported.length)await apply({mode:backgroundKind(imported[0].format),id:imported[0].id,...(calibrated.has(imported[0].id)?{useCalibration:true}:{})})
    else refresh()
    if(failures.length)ctx.notify(failures.join('; '),true)
    else ctx.notify('Imported '+imported.length+' local background'+(imported.length===1?'':'s')+'.')
  },'Upload','secondary fill')
  const fov=slider(ctx,{label:'Field of view',min:1,max:170,step:.1,unit:'°'},()=>readBackgroundFov(ctx),
    (value,phase)=>setBackgroundFov(ctx,value,phase),{tip:'Horizontal field of view. Uses the same saved camera lens as Settings and updates the view while dragging.'})
  const numeric=(id,label,min,max,unit,step=1,tip)=>{
    let warned=false
    return slider(ctx,{label,min,max,step,unit},
      ()=>ctx.s.look.sceneBackground?.[id]??current[id],
      (value,phase)=>{
        const bg=ctx.s.look.sceneBackground
        let tilt
        if(bg.room&&(id==='pitch'||id==='roll')){
          // Validate the entire new calibration before starting an edit.
          // Reject impossible tilts without aborting an ongoing valid drag.
          try{tilt=relevelRoom(bg,id==='pitch'?value:bg.pitch??0,id==='roll'?value:bg.roll??0)}
          catch(e){
            if(!warned||phase!=='drag')ctx.notify(e.message,true)
            warned=phase==='drag'
            if(phase==='end'&&ctx.pending)ctx.edit(()=>{},phase)
            return
          }
        }
        warned=false
        ctx.edit(s=>{
          const target=s.look.sceneBackground
          // Legacy in-memory rooms may not have a stored heading yet.
          if(id==='rotation'&&target.room&&target.room.rotationAnchor===undefined)
            target.room={...target.room,rotationAnchor:target.rotation??0}
          if(tilt)Object.assign(target,tilt)
          else target[id]=value
        },phase)
      },{tip})
  }
  const action=fn=>async(...args)=>{try{await fn(...args)}catch(e){ctx.error(e)}}
  const stage=ctx.stage,project=ctx.s,origin=ctx.origin
  const same=()=>ctx.s===project&&ctx.origin===origin&&ctx.s.look.sceneBackground?.id===current.id&&ctx.stage===stage&&sceneLightingMode(ctx.s.look)==='Background'
  const reset=button('Reset scene to defaults',()=>apply({mode:'panorama',id:current.id,useCalibration:true}),'RotateCcw','secondary fill')
  reset.disabled=true
  reset.title='Available when the panorama contains saved scene defaults.'
  if(current.mode==='panorama')readSceneDefaults(current.asset).then(saved=>{
    reset.disabled=!saved
  }).catch(e=>{reset.title=e.message})
  const save=button('Save to Scene Library',action(async()=>{
    if(!same())return
    const name=await sceneNameDialog(current.asset.name)
    if(!name||!same())return
    const before=JSON.stringify([readBackground(ctx.s),ctx.s.camera])
    const result=await ctx.task('Saving calibrated scene…',()=>saveSceneToLibrary(ctx,name))
    if(!result)return
    // Save a portable copy as well as the browser's local scene-library entry.
    // Its original source remains available and unmodified.
    await download(result.bytes,result.asset.name,'application/octet-stream')
    if(!same()||before!==JSON.stringify([readBackground(ctx.s),ctx.s.camera])){
      ctx.notify('Scene saved to the library. Select it to use the new defaults.');return
    }
    stage.background.aliasCalibratedScene?.(result.sourceId,result.asset)
    try{
      await setBackground(ctx,{mode:'panorama',id:result.asset.id,useCalibration:true},{calibration:readSceneDefaults,guard:()=>{
        if(!same())throw Error('Scene saved. Select it in the Background menu to use it.')
      }})
      ctx.notify('Saved '+result.asset.name+' to the Scene Library.')
    }catch(e){ctx.notify('Scene saved to the library; '+e.message,true);refresh()}
  }),'Save','secondary fill')
  const changeLightingResolution=action(async value=>{
    const resolution=Number(value)
    if(!lightingResolutions.includes(resolution)||!same())return
    const before=lightingResolution(ctx.s.look.environmentResolution)
    if(resolution===before)return
    return sceneAction('Change lighting resolution',{from:before,to:resolution},trace=>{
      if(!same()||lightingResolution(ctx.s.look.environmentResolution)!==before)return
      traceSpan(trace,'Editor commit',()=>ctx.edit(s=>{s.look.environmentResolution=resolution},'commit',{panel:true}))
    })
  })
  const calibration=current.mode==='panorama'&&[
    row('Projection',select('Panorama projection',[['infinite','Infinite skybox'],['grounded','Dome'],['room','Room']],current.projection,
      projection=>apply({mode:'panorama',id:current.id,projection}))),
    current.projection==='room'&&div('param',div('param-head',button('Edit room perimeter',action(async()=>{
      if(!same())return
      const before=JSON.stringify(readBackground(ctx.s))
      const result=await editRoomDialog(readBackground(ctx.s),stage.background.panoramaTexture?.(current.id))
      if(result&&same()&&JSON.stringify(readBackground(ctx.s))===before)
        ctx.edit(s=>Object.assign(s.look.sceneBackground,result),'commit',{panel:true})
    }),'','secondary fill readout'),div('param-tools'))),
    isGroundedProjection(current.projection)&&numeric('cameraHeightMeters','Photo capture height',.2,Math.min(3,current.room?roomMinimumHeight(current.room)-.05:3),'m',.05),
    current.projection==='grounded'&&[
      numeric('radiusMeters','Dome radius',4,100,'m',.5),
      info('Align the photographed ground in perspective. The dome approximates depth; it is not real scene geometry.')
    ],
    numeric('rotation','Background rotation',-180,180,'°',.1),
    numeric('pitch','Pitch adjustment',-90,90,'°',.1),
    numeric('roll','Roll adjustment',-90,90,'°',.1),
    current.asset.format==='hdr'&&save,
    reset
  ]
  const panorama=current.mode==='panorama',grounded=panorama&&isGroundedProjection(current.projection)
  const probeStatus=grounded&&current.lighting&&current.hdriShadowQuality!=='off'&&ctx.stage.background.watchShadowStatus?attr(h('p','info'),{'aria-live':'polite'}):null
  if(probeStatus){
    const off=ctx.stage.background.watchShadowStatus(status=>{
      probeStatus.textContent={pending:'Analyzing HDRI light sources…',failed:'Could not analyze HDRI lights. Contact shadows remain available. Toggle cast shadows to retry.'}[status]??''
      probeStatus.hidden=!probeStatus.textContent
    })
    ctx.pickerCleanups.push(off)
  }
  const showSources=grounded&&current.lighting&&current.hdriShadowQuality!=='off'&&ctx.stage.background.setShowLightSources
  const disabledByProfile=currentQuality(ctx.s.look.quality)?.flags.bDynamicShadows===false
  const subsection=(name,contents,open=false)=>section(ctx,name,contents,open,null,'scene-background-controls')
  return div('scene-background-panel',
    div('pad stack',
      library,load,
      current.mode==='solid'&&nixiePicker(ctx,'Backdrop color',()=>ctx.s.look.backdrop,
        (value,phase)=>{
          const live=phase==='drag'&&!ctx.motion.active
          ctx.edit(s=>{
            s.look.backdrop=value
            if(live)ctx.stage.previewBackdrop(value)
          },phase,{scene:!live})
        }),
      current.asset?.width>8192&&info('16K source retained · 8K viewport preview.'),
      calibration,
      !panorama&&info('Photos and solid colors keep your studio lights. Import an HDR or EXR panorama for environmental lighting.')
    ),
    subsection('Lighting',[
      current.asset?numeric('brightness','Background brightness',0,200,'%',1,
        panorama?'Scales both the panorama and its illumination when environment lighting is enabled.':'Scales the visible image only.'):
        info('Select an imported background to adjust its lighting.'),
      panorama&&[
        toggle('Use environmental lighting',current.lighting,action(on=>sceneAction('Toggle environmental lighting',{enabled:on},trace=>{
          if(!same())return
          traceSpan(trace,'Editor commit',()=>ctx.edit(s=>s.look.sceneBackground.lighting=on,'commit',{panel:true}))
        }))),
        current.lighting&&row('Lighting resolution',select('Lighting resolution',lightingResolutions.map(value=>[value,value/1024+'K']),lightingResolution(ctx.s.look.environmentResolution),changeLightingResolution)),
        current.lighting&&numeric('lightingIntensity','Environment light',0,environmentIntensityLimit,'%',1,
          'Multiplied by Background brightness; 100% is half the original HDRI gain.'),
        grounded&&numeric('groundShadowStrength','Contact shadow',0,100,'%'),
        grounded&&current.lighting&&[
          row('HDRI cast shadows',select('HDRI cast shadows',[['off','Off'],['low','Low · up to 4 sources'],['medium','Medium · up to 8 sources'],['high','High · up to 16 sources'],['ultra','Ultra · up to 64 sources']],current.hdriShadowQuality,
            value=>ctx.edit(s=>{s.look.sceneBackground.hdriShadowQuality=value},'commit',{panel:true}))),
          current.hdriShadowQuality!=='off'&&[
            row('Shadow resolution',select('Shadow resolution',shadowResolutions.map(value=>[value,value+' × '+value]),current.hdriShadowResolution,
              value=>ctx.edit(s=>{s.look.sceneBackground.hdriShadowResolution=Number(value)},'commit',{panel:true}))),
            disabledByProfile&&info('Enable Dynamic shadows in Rendering quality to preview HDRI casts.'),
            ctx.s.look.floor===false&&info('Show the floor to preview HDRI casts.'),
            probeStatus,
            showSources&&toggle('Show light sources',ctx.stage.background.showLightSources,on=>{
              ctx.stage.background.setShowLightSources(on);ctx.stage.render()
            }),
            numeric('hdriShadowStrength','Cast shadow intensity',0,100,'%'),
            numeric('hdriShadowSoftness','Cast shadow softness',0,200,'%',1,'Scales the angular spread of the HDRI light-source regions.'),
            info('HDRI shadows follow the calibrated scene geometry and update with the character. More sources and higher resolution use more GPU work.')
          ]
        ]
      ],
      reflectionCacheControls(ctx)
    ]),
    subsection('Camera',[fov]),
    subsection('Character',grounded?[
      numeric('placementXMeters','Placement X',-5,5,'m',.01,'Horizontal position in the photographed scene (world X).'),
      numeric('placementYMeters','Placement Y',-5,5,'m',.01,'Horizontal depth in the photographed scene (world Z).'),
      numeric('groundOffsetMeters','Placement Z (Ground level)',-1,1,'m',.01,'Raises or lowers the photographed ground relative to the character.')
    ]:[info('Select Dome or Room to adjust placement.')])
  )
}
