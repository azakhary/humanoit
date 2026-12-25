import type {Assistant,Loose} from '../app/types.ts'
import type {ReactNode} from 'react'
import type {phases} from './status.js'

export type Phase=keyof typeof phases
export type Status='locked'|'ready'|'working'|'review'|'rejected'|'approved'|'done'|'paused'|'error'
export type Outputs=Record<string,string>
export type Message={id:string,role:'user'|'agent'|'system',time:number,text?:string,images:string[]}
export type Agent={id:string,name:string,tokens:number|null,summary?:string}
export type Verdict='PASS'|'REVISE'|'UNVERIFIED'
type ReviewEntry={revision:number,decision?:'draft'|'approved'|'rejected',reviewer?:string,role?:string,verdict?:Verdict
  notes?:string,correction?:string,closes?:number[],exceptions?:string[]}
export type Proof={imageId:string,kind:string,feature?:string,stale?:boolean,meta?:{layerId?:string}}
export type Apparel={
  verdict?:Verdict,draft?:boolean,weakest?:string,motion?:unknown
  exceptions:string[],features?:string[],layerIds?:string[],proofs?:Proof[],reviews?:ReviewEntry[],decisions?:ReviewEntry[]
}
export type WizardNode={
  id:string,title:string,status:Status,summary:string,agents:Agent[],messages:Message[],outputs:Outputs
  decision?:string,job?:string,reportedAt?:number,scanId?:string,legacyReview?:boolean
  apparel?:Apparel,accepted?:{exceptions:string[]},headReviews?:{verdict:Verdict}[]
  surface?:{meanMm?:number,motionFlags?:number,blinkSteps?:number}
}
export type WizardState={
  id:string,revision:number,started:boolean,paused:boolean,instructionsCopied:boolean
  tripo:boolean,allowGeneration:boolean,allowHair:boolean
  nodes:Record<string,WizardNode>,images:Record<string,{name?:string}>
}
export type WizardEvent={type:string,nodeId?:string,reviewImage?:string,[key:string]:Loose}
export type Act=(event:WizardEvent)=>Promise<Loose>
export type ImageUrl=(id:string)=>string

export type Shot={id:string,label:string}
export type Gallery={items:Shot[],initial:number}
export type Thumbnail=(id:string,label:string,gallery?:Gallery)=>ReactNode
export type Piece={id:string,kind:'crop'|'detail'|'reference',angle:'front'|'side',top?:number,bottom?:number,offset?:number,feature?:string}

export type CardProps={
  state:WizardState,busy:boolean,act:Act,imageUrl:ImageUrl,downloadScan(id:string):unknown,notify(text:string):void
}
export type Handoff={id:string,text():string|Promise<string>,copied():void}
export type Integration={assistant:Assistant,handoff:Handoff,onSettings(page:string):unknown}

type Wire={from:string,to:string,d:string}
type Port={from:string,to:string,start:Anchor,end:Anchor}
type Anchor={left:number,top:number,spacing:number}
export type Card={id:string,x:number,y:number,inputs:Port[],outputs:Port[]}
export type Plan={cards:Card[],wires:Wire[],pieces:string[],byId:Record<string,Card>,top:number,bottom:number,right:number}
export type Overview={kind:string,caption?:string,images?:{slot:string,id?:string}[],rows?:(WizardNode&{image?:string})[],piece?:Piece}
