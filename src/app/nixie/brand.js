import pkg from '../../../package.json' with {type:'json'}
import {h,span} from '../ui.js'

const version='v'+pkg.version.replace(/^(\d+\.\d+)\.0$/,'$1')
export const versionLabel=()=>h('small','pg-brand-version','2.9')
export const editorName=()=>h('strong','pg-brand-name','Character',span('',' Creator'),h('small','pg-brand-version','2.9'))
