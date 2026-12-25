import {createElement,type SVGProps} from 'react'
import {drawing,type IconName} from './icons.ts'

const names:Record<string,string>={strokeWidth:'stroke-width',strokeLinecap:'stroke-linecap',strokeLinejoin:'stroke-linejoin'}
const props=(values:Record<string,string|number>)=>Object.fromEntries(Object.entries(values).map(([key,value])=>
  [Object.keys(names).find(name=>names[name]===key)??key,value]))
export type IconProps=SVGProps<SVGSVGElement>&{size?:number|string}
function make(name:IconName){
  const [style,shapes]=drawing(name)
  return function Icon({size=24,...rest}:IconProps){
    return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...props(style)} {...rest}>
      {shapes.map(([tag,values],i)=>createElement(tag,{key:i,...props(values)}))}
    </svg>
  }
}
export const ArrowDown=make('ArrowDown')
export const ArrowRight=make('ArrowRight')
export const Blend=make('Blend')
export const Box=make('Box')
export const Brush=make('Brush')
export const Check=make('Check')
export const ChevronDown=make('ChevronDown')
export const ChevronLeft=make('ChevronLeft')
export const ChevronRight=make('ChevronRight')
export const CircleAlert=make('CircleAlert')
export const CircleCheck=make('CircleCheck')
export const CircleX=make('CircleX')
export const Clock=make('Clock')
export const Copy=make('Copy')
export const Download=make('Download')
export const Eye=make('Eye')
export const ImagePlus=make('ImagePlus')
export const Images=make('Images')
export const Layers=make('Layers')
export const Link2=make('Link2')
export const LoaderCircle=make('LoaderCircle')
export const LockKeyhole=make('LockKeyhole')
export const Maximize=make('Maximize')
export const Mic=make('Mic')
export const Minus=make('Minus')
export const Pause=make('Pause')
export const PersonStanding=make('PersonStanding')
export const Play=make('Play')
export const Plus=make('Plus')
export const RotateCcw=make('RotateCcw')
export const ScanFace=make('ScanFace')
export const SendHorizontal=make('SendHorizontal')
export const Shirt=make('Shirt')
export const Square=make('Square')
export const UserRoundCheck=make('UserRoundCheck')
export const Workflow=make('Workflow')
export const X=make('X')
export const ZoomIn=make('ZoomIn')
