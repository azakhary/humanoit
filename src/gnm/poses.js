import {templates} from '../posing/templates.js'

export const poses={relaxed:'Relaxed',a:'A-pose',t:'T-pose',contrapposto:'Contrapposto',stride:'Stride',squat:'Squat',reach:'Reach',
  ...Object.fromEntries(Object.entries(templates).map(([id,v])=>[id,v.label]))}
