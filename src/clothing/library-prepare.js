import {createGarmentPrograms} from './garment-programs.js'
import {hasContacts,prepareContacts} from './contact.js'
import {createDynamics} from '../dynamics/engine.js'
import {libraryCache} from './library-cache.js'

// A second photo is loaded only if someone pauses on this card. Leave
// the original in place until the profile has decoded, even on a slow link.
function profileView(card){
  const front=card.querySelector('img')
  let profile,timer
  function show(){
    clearTimeout(timer)
    const ticket=timer=setTimeout(async()=>{
      if(!card.isConnected)return
      if(!profile){
        profile=new Image()
        profile.alt=''
        profile.src=front.src.replace(/\.webp$/,'-side.webp')
      }
      try{
        await profile.decode()
        if(timer===ticket&&front.isConnected)front.replaceWith(profile)
      }catch{if(timer===ticket)profile=null}
    },260)
  }
  function hide(){
    clearTimeout(timer)
    timer=null
    if(profile?.isConnected)profile.replaceWith(front)
  }
  return {show,hide}
}

// A hidden worn layer still needs a fit before it is shown again.
export const unprepared=(items,worn)=>items.filter(item=>!worn?.some(i=>i.visible&&i.id===item.id))

// Fitting is speculative. Only an explicitly chosen card gets to run its
// undoable edit. Clicked cards wait in line and are worn in click order.
export function prepareLibrary(ctx){
  const capacity=Math.max(1,Math.min(4,(navigator.hardwareConcurrency||4)-1))
  const fits=libraryCache(undefined,capacity)
  let programs,stage,queue=[]
  const open=()=>ctx.tab==='Clothing'&&ctx.sub==='Library'
  const historyChanged=()=>ctx.dom?.updateHistory?.()
  // A new array tells a running worker to stop.
  function drop(){
    if(!queue.length)return
    for(const {card} of queue)card.removeAttribute('aria-busy')
    queue=[]
    historyChanged()
  }
  function clear(){
    drop()
    fits.clear()
    programs?.dispose()
    programs=stage=null
  }
  function shadersForStage(){
    if(stage!==ctx.stage){
      programs?.dispose()
      stage=ctx.stage
      programs=createGarmentPrograms(stage)
    }
    return programs
  }
  async function work(){
    const list=queue
    // An edit is ignored while a task loads, and would join an unfinished drag.
    const busy=()=>list===queue&&open()&&(ctx.loading||ctx.pending)
    const stopped=()=>{
      if(list===queue&&!open())drop()
      return list!==queue
    }
    while(list.length){
      while(busy())await new Promise(resolve=>setTimeout(resolve,50))
      if(stopped())return
      const entry=list[0],{prepare,apply,choice}=entry
      if(prepare){
        try{
          // Give the browser a chance to paint the selection before
          // starting a cold recipe.
          await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
          if(stopped())return
          await prepare(choice)
        }catch(error){
          // A blocked worker or missing driver extension must not make a
          // previously wearable piece inaccessible. Use the normal live fit.
          console.warn('Preparing clothing on demand.',error)
        }
        while(busy())await new Promise(resolve=>setTimeout(resolve,50))
        if(stopped())return
      }
      list.shift()
      entry.card.removeAttribute('aria-busy')
      if(!list.length)historyChanged()
      try{apply(choice)}catch(error){ctx.error(error)}
    }
  }
  // load fetches what a card wears. It runs only for a chosen card.
  function connect(card,recipe,key=card,profileOnly=false,load){
    const apply=card.onclick
    // Filters and failed edits can rebuild a card while it waits. Keep
    // the original action, but move its indicator to the replacement.
    const waiting=queue.find(entry=>entry.key===key)
    if(waiting){
      waiting.card.removeAttribute('aria-busy')
      waiting.card=card
      card.setAttribute('aria-busy','true')
    }
    let timer,prepare=load
    if(recipe){
      prepare=choice=>{
        const items=recipe(choice).items.filter(item=>item.visible)
        const fresh=unprepared(items,ctx.s.wardrobe?.items)
        // Start both before awaiting either. No garment IDs, motion bakes or
        // project state are committed by merely hovering over the library.
        const shaders=shadersForStage().warm(items)
        const {model}=ctx,body=ctx.runtime.root
        let fitting
        if(!ctx.motion.active&&!ctx.motion.dynamic){
          // The torn knit in Plum presses on a small area of the leg. Fit
          // against the same indentation, without advancing the live solver.
          const frame=hasContacts({items})?createDynamics(body,model).garments(
            model,ctx.s.dynamics,prepareContacts({items},undefined,model)):model
          fitting=fits.prepare(body,model,fresh,frame)
        }
        return Promise.all([fitting,shaders])
      }
    }
    // Sewn pieces have a second photograph too. Their pattern depends on
    // the wearer's measurements, so draft them only on an explicit click.
    if(recipe||profileOnly){
      const profile=profileView(card)
      const warm=()=>{
        clearTimeout(timer)
        profile.show()
        if(!prepare)return
        timer=setTimeout(()=>{
          if(queue.length||!card.isConnected||!open()||ctx.loading)return
          try{prepare().catch(()=>{})}catch{}
        },80)
      }
      card.onpointerenter=event=>{if(event.pointerType!=='touch')warm()}
      card.onpointerleave=card.onblur=()=>{
        clearTimeout(timer)
        profile.hide()
      }
      card.onfocus=()=>{if(card.matches(':focus-visible'))warm()}
    }
    // A held Enter repeats the click, with no detail to tell it from a first one.
    card.onkeydown=event=>{if(event.repeat&&event.key==='Enter')event.preventDefault()}
    card.onclick=event=>{
      clearTimeout(timer)
      // Skip the second click of a double click and a card which already waits.
      if(event?.detail>1||queue.some(entry=>entry.key===key)||!open()||ctx.loading)return
      // A queued fit may outlive its card. Keep only the modifier the
      // wearer used when choosing it, without retaining the browser event.
      const choice={shiftKey:!!event?.shiftKey}
      if(!prepare&&!queue.length&&!ctx.pending){
        try{return apply(choice)}catch(error){ctx.error(error);return}
      }
      card.setAttribute('aria-busy','true')
      if(queue.push({card,prepare,apply,key,choice})===1){
        historyChanged()
        return work()
      }
    }
    return card
  }
  return {connect,drop,get pending(){return queue.length>0},read:fits.read,clear,warmStockings:items=>shadersForStage().warmStockings(items)}
}
