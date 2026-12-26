// As much of a page as a panel or a dialog needs to be built and read, without a browser.
import {registerHooks} from 'node:module'

class Element{
  children=[];attrs={};style={};dataset={};classList={add(){},remove(){}}
  append(...nodes){this.children.push(...nodes)}
  appendChild(node){this.append(node)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(key,value){this.attrs[key]=value}
  getAttribute(key){return this.attrs[key]}
  showModal(){}
  remove(){}
  get lastElementChild(){return this.children.at(-1)}
  get text(){return this.textContent??this.children.map(child=>child.text??child).join('')}
  find(match){return match(this)?this:this.children.map(child=>child.find?.(match)).find(Boolean)}
}
// Modules in stubs, by the end of their path, are replaced by the source given there.
export function smallPage(t,stubs={}){
  const stub=name=>Object.keys(stubs).find(path=>name.endsWith(path))
  const hooks=registerHooks({
    resolve:(name,context,next)=>stub(name)?{url:'stub:'+stub(name),shortCircuit:true}:next(name,context),
    load:(url,context,next)=>url.startsWith('stub:')||url.endsWith('.css')?
      {format:'module',source:stubs[url.slice(5)]??'',shortCircuit:true}:next(url,context)
  })
  const {document}=globalThis,make=()=>new Element()
  globalThis.document={body:make(),createElement:make,createElementNS:make}
  t.after(()=>{globalThis.document=document;hooks.deregister()})
  return globalThis.document
}
