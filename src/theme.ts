export type ThemeId = 'night'|'mist'|'ocean'|'forest'|'ember'

export const themeList:{id:ThemeId;label:string;swatch:string[]}[] = [
  {id:'night', label:'夜色', swatch:['#0d1017','#141821','#79a2ff']},
  {id:'mist', label:'浅色', swatch:['#f4f6fb','#ffffff','#3b6fe8']},
  {id:'ocean', label:'深海', swatch:['#07151c','#0c1e27','#3ec8c8']},
  {id:'forest', label:'松林', swatch:['#0e1410','#151c17','#6fbf7a']},
  {id:'ember', label:'余晖', swatch:['#140e0c','#1c1412','#e08a4b']},
]

const ids = new Set(themeList.map(t=>t.id))
export function asTheme(value:unknown):ThemeId {
  return ids.has(value as ThemeId) ? value as ThemeId : 'night'
}

export function applyTheme(id:ThemeId) {
  document.documentElement.dataset.theme = asTheme(id)
}

export function termTheme(id:ThemeId) {
  return themes[asTheme(id)]
}

const themes:Record<ThemeId,{
  background:string; foreground:string; cursor:string; cursorAccent:string
  selectionBackground:string; selectionForeground:string; selectionInactiveBackground:string
  black:string; red:string; green:string; yellow:string; blue:string; magenta:string; cyan:string; white:string
  brightBlack:string; brightRed:string; brightGreen:string; brightYellow:string; brightBlue:string
  brightMagenta:string; brightCyan:string; brightWhite:string
}> = {
  night:{
    background:'#0d1017', foreground:'#d2d8e5', cursor:'#83a9ff', cursorAccent:'#0d1017',
    selectionBackground:'#3d5f9a', selectionForeground:'#ffffff', selectionInactiveBackground:'#2a3f66',
    // ANSI white 略压暗，避免 Vim Visual 反色/浅底高亮时浅字叠浅底
    black:'#181c27', red:'#ff7283', green:'#59d49f', yellow:'#f4c675', blue:'#6d9eff', magenta:'#bb94f9', cyan:'#6ad5e9', white:'#c8cedc',
    brightBlack:'#8993a8', brightRed:'#fc846d', brightGreen:'#52dfa5', brightYellow:'#fbd287', brightBlue:'#79a6ff',
    brightMagenta:'#b39dff', brightCyan:'#65c5ff', brightWhite:'#e8ecf8',
  },
  mist:{
    background:'#f7f8fc', foreground:'#2a3142', cursor:'#3b6fe8', cursorAccent:'#ffffff',
    selectionBackground:'#3b6fe8', selectionForeground:'#ffffff', selectionInactiveBackground:'#9db6ef',
    black:'#2a3142', red:'#c44757', green:'#2e9a68', yellow:'#b3872c', blue:'#3b6fe8', magenta:'#8a5ad4', cyan:'#2a8ea3', white:'#d8dce8',
    brightBlack:'#6b7388', brightRed:'#d45d6a', brightGreen:'#3cb07a', brightYellow:'#c9a03a', brightBlue:'#5b86f0',
    brightMagenta:'#9d73e0', brightCyan:'#3aa8be', brightWhite:'#1a2030',
  },
  ocean:{
    background:'#07151c', foreground:'#c5dde4', cursor:'#4de0d4', cursorAccent:'#07151c',
    selectionBackground:'#1f6a78', selectionForeground:'#ffffff', selectionInactiveBackground:'#164850',
    black:'#0c1e27', red:'#ff7a8a', green:'#4fd4a0', yellow:'#e4c46a', blue:'#5eb8e8', magenta:'#b08ae8', cyan:'#3ec8c8', white:'#c0d4dc',
    brightBlack:'#7a99a6', brightRed:'#ff8f9c', brightGreen:'#62e0b0', brightYellow:'#f0d580', brightBlue:'#78c8f0',
    brightMagenta:'#c4a4f0', brightCyan:'#5edada', brightWhite:'#e0f0f6',
  },
  forest:{
    background:'#0e1410', foreground:'#d0ddd2', cursor:'#7dcc86', cursorAccent:'#0e1410',
    selectionBackground:'#2f6a3c', selectionForeground:'#ffffff', selectionInactiveBackground:'#234830',
    black:'#151c17', red:'#e07878', green:'#6fbf7a', yellow:'#d4c06a', blue:'#7aa8d4', magenta:'#b090d0', cyan:'#6cb8a8', white:'#c4d0c8',
    brightBlack:'#7a8a7e', brightRed:'#ee8c8c', brightGreen:'#86d490', brightYellow:'#e4d080', brightBlue:'#90bce4',
    brightMagenta:'#c4a8e0', brightCyan:'#84ccbc', brightWhite:'#e4eee6',
  },
  ember:{
    background:'#140e0c', foreground:'#e6d6c8', cursor:'#e08a4b', cursorAccent:'#140e0c',
    selectionBackground:'#8a4a22', selectionForeground:'#ffffff', selectionInactiveBackground:'#5a3020',
    black:'#1c1412', red:'#e07070', green:'#8cbc78', yellow:'#e0b45a', blue:'#7aa0d4', magenta:'#c890b0', cyan:'#70b8b0', white:'#d8c8b8',
    brightBlack:'#8a7a70', brightRed:'#f08888', brightGreen:'#a0d08c', brightYellow:'#f0c870', brightBlue:'#94b4e0',
    brightMagenta:'#d8a8c0', brightCyan:'#88ccc4', brightWhite:'#f4e8dc',
  },
}
