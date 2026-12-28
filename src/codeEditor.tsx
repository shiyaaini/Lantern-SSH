import {useEffect,useRef} from 'react'
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightActiveLineGutter,drawSelection} from '@codemirror/view'
import {EditorState} from '@codemirror/state'
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands'
import {HighlightStyle,StreamLanguage,bracketMatching,foldGutter,indentOnInput,syntaxHighlighting} from '@codemirror/language'
import {searchKeymap} from '@codemirror/search'
import {tags as t} from '@lezer/highlight'
import {python} from '@codemirror/lang-python'
import {javascript} from '@codemirror/lang-javascript'
import {json} from '@codemirror/lang-json'
import {html} from '@codemirror/lang-html'
import {css} from '@codemirror/lang-css'
import {yaml} from '@codemirror/lang-yaml'
import {shell} from '@codemirror/legacy-modes/mode/shell'
import {powerShell} from '@codemirror/legacy-modes/mode/powershell'
import {toml} from '@codemirror/legacy-modes/mode/toml'
import {standardSQL} from '@codemirror/legacy-modes/mode/sql'
import {xml} from '@codemirror/legacy-modes/mode/xml'
import {go} from '@codemirror/legacy-modes/mode/go'
import {rust} from '@codemirror/legacy-modes/mode/rust'
import {c,cpp,java,csharp,kotlin} from '@codemirror/legacy-modes/mode/clike'
import {properties} from '@codemirror/legacy-modes/mode/properties'
import {nginx} from '@codemirror/legacy-modes/mode/nginx'
import {dockerFile} from '@codemirror/legacy-modes/mode/dockerfile'
import type {Extension} from '@codemirror/state'

const highlight=HighlightStyle.define([
  {tag:t.keyword,color:'var(--cm-keyword)'},
  {tag:[t.atom,t.bool,t.null,t.special(t.variableName)],color:'var(--cm-atom)'},
  {tag:[t.number,t.integer,t.float],color:'var(--cm-number)'},
  {tag:[t.string,t.special(t.string),t.character,t.regexp],color:'var(--cm-string)'},
  {tag:[t.comment,t.blockComment,t.lineComment,t.docComment],color:'var(--cm-comment)',fontStyle:'italic'},
  {tag:[t.function(t.variableName),t.function(t.propertyName),t.definition(t.function(t.variableName))],color:'var(--cm-function)'},
  {tag:[t.typeName,t.className,t.namespace,t.macroName],color:'var(--cm-type)'},
  {tag:[t.propertyName,t.attributeName,t.labelName],color:'var(--cm-property)'},
  {tag:[t.variableName,t.name,t.definition(t.variableName)],color:'var(--cm-variable)'},
  {tag:[t.operator,t.punctuation,t.separator,t.bracket],color:'var(--cm-operator)'},
  {tag:[t.tagName],color:'var(--cm-tag)'},
  {tag:[t.meta,t.modifier,t.annotation,t.processingInstruction],color:'var(--cm-meta)'},
  {tag:t.invalid,color:'#e05b70'},
])

const editorTheme=EditorView.theme({
  '&':{height:'100%',fontSize:'13px',backgroundColor:'var(--base)',color:'var(--ink)'},
  '&.cm-focused':{outline:'none'},
  '.cm-scroller':{fontFamily:'var(--mono)',lineHeight:'1.55',overflow:'auto'},
  '.cm-content':{caretColor:'var(--blue)',padding:'12px 0',minHeight:'100%'},
  '.cm-line':{padding:'0 14px'},
  '.cm-gutters':{
    backgroundColor:'var(--base)',color:'var(--muted)',border:'none',
    borderRight:'1px solid var(--line)',minWidth:'40px',
  },
  '.cm-gutterElement':{padding:'0 8px 0 10px'},
  '.cm-activeLine':{backgroundColor:'color-mix(in srgb,var(--hover) 72%,transparent)'},
  '.cm-activeLineGutter':{backgroundColor:'color-mix(in srgb,var(--hover) 72%,transparent)',color:'var(--ink)'},
  '.cm-selectionBackground,.cm-content ::selection':{backgroundColor:'color-mix(in srgb,var(--select) 78%,transparent)!important'},
  '&.cm-focused .cm-selectionBackground':{backgroundColor:'color-mix(in srgb,var(--select) 88%,transparent)!important'},
  '.cm-cursor,.cm-dropCursor':{borderLeftColor:'var(--blue)'},
  '.cm-foldPlaceholder':{background:'var(--chip)',border:'none',color:'var(--muted)'},
})

function languageFor(name:string):Extension|Extension[]{
  const base=(name.split(/[/\\]/).pop()||name).toLowerCase()
  if(base==='dockerfile'||base.endsWith('.dockerfile'))return StreamLanguage.define(dockerFile)
  if(base==='nginx.conf'||base.endsWith('.nginx'))return StreamLanguage.define(nginx)
  if(/^\.(bashrc|bash_profile|bash_logout|bash_aliases|zshrc|zprofile|zshenv|zlogin|profile|exports|functions|aliases)$/.test(base)
    ||base==='profile'||base==='environment'||base==='crontab'
    ||/\.(sh|bash|zsh|profile|bashrc|zshrc)$/.test(base))
    return StreamLanguage.define(shell)
  if(/^\.(gitconfig|npmrc|yarnrc|inputrc|curlrc|wgetrc|selected_editor|vimrc|gvimrc|nanorc)$/.test(base)
    ||base==='hosts'||base==='hostname'||base==='fstab'||base==='passwd'||base==='group'
    ||base==='shadow'||base==='sudoers'||base==='sources.list'||/\.list$/.test(base))
    return StreamLanguage.define(properties)
  const ext=base.includes('.')?base.slice(base.lastIndexOf('.')+1):''
  switch(ext){
    case 'py':return python()
    case 'js':case 'mjs':case 'cjs':return javascript()
    case 'jsx':return javascript({jsx:true})
    case 'ts':return javascript({typescript:true})
    case 'tsx':return javascript({jsx:true,typescript:true})
    case 'json':return json()
    case 'html':case 'htm':case 'svg':return html()
    case 'css':case 'scss':case 'less':return css()
    case 'yml':case 'yaml':return yaml()
    case 'sh':case 'bash':case 'zsh':return StreamLanguage.define(shell)
    case 'ps1':return StreamLanguage.define(powerShell)
    case 'toml':return StreamLanguage.define(toml)
    case 'sql':return StreamLanguage.define(standardSQL)
    case 'xml':return StreamLanguage.define(xml)
    case 'go':return StreamLanguage.define(go)
    case 'rs':return StreamLanguage.define(rust)
    case 'c':case 'h':return StreamLanguage.define(c)
    case 'cc':case 'cpp':case 'cxx':case 'hpp':case 'hh':return StreamLanguage.define(cpp)
    case 'java':return StreamLanguage.define(java)
    case 'cs':return StreamLanguage.define(csharp)
    case 'kt':case 'kts':return StreamLanguage.define(kotlin)
    case 'ini':case 'conf':case 'cfg':case 'env':case 'properties':case 'editorconfig':
    case 'service':case 'timer':case 'socket':case 'mount':case 'path':case 'target':
    case 'desktop':case 'rules':case 'rc':
      return StreamLanguage.define(properties)
    default:return []
  }
}

type Props={
  value:string
  filename:string
  onChange:(value:string)=>void
  onSave?:()=>void
  autoFocus?:boolean
}

export function CodeEditor({value,filename,onChange,onSave,autoFocus}:Props){
  const host=useRef<HTMLDivElement>(null)
  const view=useRef<EditorView|null>(null)
  const syncing=useRef(false)
  const onChangeRef=useRef(onChange)
  const onSaveRef=useRef(onSave)
  onChangeRef.current=onChange
  onSaveRef.current=onSave

  useEffect(()=>{
    if(!host.current)return
    const next=new EditorView({
      parent:host.current,
      state:EditorState.create({
        doc:value,
        extensions:[
          editorTheme,
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          drawSelection(),
          history(),
          foldGutter(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(highlight,{fallback:true}),
          languageFor(filename),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
            {key:'Mod-s',run:()=>{onSaveRef.current?.();return true}},
          ]),
          EditorView.updateListener.of(update=>{
            if(update.docChanged&&!syncing.current)onChangeRef.current(update.state.doc.toString())
          }),
          EditorView.contentAttributes.of({spellcheck:'false'}),
        ],
      }),
    })
    view.current=next
    if(autoFocus)next.focus()
    return ()=>{next.destroy();view.current=null}
  },[filename])

  useEffect(()=>{
    const current=view.current
    if(!current)return
    const text=current.state.doc.toString()
    if(text===value)return
    syncing.current=true
    current.dispatch({changes:{from:0,to:text.length,insert:value}})
    syncing.current=false
  },[value])

  return <div className="fileEditor codeEditor" ref={host}/>
}
