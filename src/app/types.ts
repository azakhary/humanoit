import type {OrthographicCamera,PerspectiveCamera} from 'three'
import type {editorFrame} from './frame.ts'
import type {propertyInspector} from './inspector.ts'
import type {MenuChoice} from './controls/menu.ts'
import type {IconName} from './icons.ts'

export type Child=Node|string|number|null|undefined|false|Child[]
export type Phase='drag'|'end'|'commit'
export type Tab='Body'|'Face'|'Eyes'|'Hair'|'Hands'|'Feet'|'Style'|'Clothing'|'Pose'|'Dynamics'|'Animation'
export type Section=Tab|'Presets'
export type Engine='epic'|'momentum'

// The engine is JavaScript and owns the shape of a saved character.
export type Loose=any
export type CharacterState={engine:Engine,name:string,preset:string,pose:string,look:Record<string,Loose>,[key:string]:Loose}

export type Camera=PerspectiveCamera|OrthographicCamera

export type ProjectRow={name:string,path:string,file?:string,id?:string,folder?:string,folderId?:string,
  session?:object,current?:boolean,thumb?:string,updated?:number}

export type EditOptions={scene?:boolean,panel?:boolean,measure?:boolean,range?:boolean,[key:string]:Loose}

export type ProjectStore={
  folder:string,id?:string,projectsName?:string,connected?:boolean,sessionOnly?:boolean,managed?:boolean
  choose?():Promise<unknown>,authorize?():Promise<unknown>
  [key:string]:Loose
}

export type Files={
  projects():ProjectRow[]
  switchTo(session?:object):void
  open(row:ProjectRow):Promise<unknown>
  show():void
  fresh():void
  save(as?:boolean):void
  close(session?:object):void
  recovery:{copy?:CharacterState}
}

export type Assistant={
  enabled:boolean,paired:boolean,linked:boolean,status:string,control:boolean,capture:boolean,files:boolean
  changes:EventTarget
  enable(on:boolean,launcher:unknown,permissions:Record<string,boolean>):void
  setPermission(scope:string,on:boolean):void
}

// Members the interface relies on. The engine adds more while it starts.
export type Context={
  s:CharacterState
  tab:Tab
  sub:string
  open:Map<string,boolean>
  undo:unknown[]
  redo:unknown[]
  loading?:boolean
  pending?:boolean
  adding?:boolean
  comparing?:string|null
  fieldQuery?:string
  resetLabel:string
  origin:{state:CharacterState,id?:unknown,updated?:number}
  files:Files
  assistant:Assistant
  inspector:ReturnType<typeof propertyInspector>
  pickerCleanups:(()=>void)[]
  dom:{root:HTMLElement,editor:HTMLElement,update():void,[key:string]:Loose}
  view:{
    orient(view:string|null,animate?:boolean):void,name():string,pan(x:number,y:number):void,rotate(x:number,y:number):void
    zoom(factor:number,animate?:boolean):void,turntable():void,spin:boolean
  }
  stage:{camera:Camera,baseDistance:number,orbit:{getDistance():number},[key:string]:Loose}
  watch(paint:()=>void):void
  edit(change:(state:CharacterState)=>unknown,phase?:Phase,options?:EditOptions):void
  travel(step:1|-1):void
  save(preset?:boolean):void
  focus(area:string,animate?:boolean,side?:string):void
  switchTab(tab:Tab,keep?:boolean,sub?:string):void
  switchSub(sub:string):void
  resetPart(all?:boolean):void
  maximize():void
  updateView():void
  capture():void
  exportMenu():void
  changeEngine():void
  drawer(name:'gallery'|'inspector'|null):void
  menu(anchor:HTMLElement):void
  fileChoices():MenuChoice[]
  showMenu(anchor:HTMLElement,choices:MenuChoice[]):void
  preferences(page?:string):HTMLDialogElement
  help():void
  notify(message:string,error?:boolean):void
  renameProject():void
  downloadProject(state?:CharacterState):void
  closeWizard?:()=>void
  toggleProjection?:()=>void
  [key:string]:Loose
}
export type Frame=ReturnType<typeof editorFrame>
export type Choices=readonly(string|readonly[id:string|number|null,name:string,icon?:IconName]|{id:string,label?:string,name?:string,icon?:IconName})[]|
  Record<string,string|{label?:string,name?:string}>
