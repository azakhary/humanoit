const apple=/Mac|iP(hone|ad|od)/.test(navigator.platform)
// Shortcuts are written once, the way a Mac shows them: '⇧⌘S', '⌘,', 'Tab'.
export function keysOf(shortcut:string):string[]{
  const mod=shortcut.includes('⌘'),shift=shortcut.includes('⇧'),key=shortcut.replace(/[⇧⌘]/g,'')
  return apple?[shift&&'⇧',mod&&'⌘',key].filter(x=>!!x) as string[]:
    [mod&&'Ctrl',shift&&'Shift',key].filter(x=>!!x) as string[]
}
export const shortcutText=(shortcut:string)=>keysOf(shortcut).join(apple?'':'+')
export const ariaKeys=(shortcut:string)=>[shortcut.includes('⌘')&&(apple?'Meta':'Control'),shortcut.includes('⇧')&&'Shift',
  shortcut.replace(/[⇧⌘]/g,'')].filter(Boolean).join('+')
// Tooltips end with their shortcut: 'Undo (⌘Z)'.
export const localTip=(tip:string)=>tip.replace(/\(([⇧⌘]+[^()\s]+)\)$/,(_,keys:string)=>'('+shortcutText(keys)+')')

function cap(text:string){
  const el=document.createElement('kbd')
  el.dataset.slot='kbd'
  el.textContent=text
  return el
}
export function kbd(shortcut:string){
  const group=document.createElement('kbd')
  group.dataset.slot='kbd-group'
  group.translate=false
  group.append(...keysOf(shortcut).map(cap))
  return group
}
const named=/([⇧⌘]+(?:[^\s⇧⌘]))|\b(Shift|Alt|Ctrl|Space|Tab|Esc|Enter)\b|(?<![\p{L}\p{N}])([A-Z0-9])(?![\p{L}\p{N}])/gu
// Turns 'Shift + 1 / 3' into key caps with the words between them left as text.
export function keyHint(text:string){
  const hint=document.createElement('span')
  hint.dataset.slot='key-hint'
  hint.translate=false
  let end=0
  for(const match of text.matchAll(named)){
    hint.append(text.slice(end,match.index),match[1]?kbd(match[1]):cap(match[0]))
    end=match.index+match[0].length
  }
  hint.append(text.slice(end))
  return hint
}
