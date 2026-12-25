import {ChevronDown} from '../app/react-icons.tsx'
import type {KeyboardEvent} from 'react'
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@ui-sdk/react/select'

const keep=(event:KeyboardEvent)=>{if(!['Escape','Tab'].includes(event.key)&&!event.metaKey&&!event.ctrlKey)event.stopPropagation()}

type PickProps={label:string,value:string,items:{value:string,label:string}[],onChange(value:string):void,placeholder?:string,className?:string}
export function Pick({label,value,items,onChange,placeholder='',className=''}:PickProps){
  return <span className={'hw-pick '+className} onKeyDown={keep}>
    <Select value={value||null} items={items} placeholder={placeholder}
      onValueChange={next=>{if(next!=null&&next!==value)onChange(next)}}>
      <SelectTrigger aria-label={label}><SelectValue/><ChevronDown size={13} className="ic" aria-hidden="true"/></SelectTrigger>
      <SelectContent sideOffset={2}>
        {items.map(item=><SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </span>
}
