import {useState,useEffect,useLayoutEffect,useRef,useReducer,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {Activity,ChevronDown,ChevronRight,ChevronsDownUp,ClipboardPaste,Copy,Ellipsis,Folder,FolderOpen,Maximize,Minus,Minimize,PanelLeft,PanelRight,Plus,RemoveFormatting,RotateCw,Search,Server,Settings,ShieldCheck,Signal,Sparkles,Square,SquareTerminal,Trash2,X,ArrowUp,ArrowDown,Unplug,Loader2,SendHorizontal} from 'lucide-react'
import {api,read,errorText,sameConnection,clipWrite,clipRead,asPlain,isAuthFailure,type Host,type Options,type AIConfig,type LogEntry} from './types'
import {Session,attachLinuxMouse,screenText} from './session'
import {Empty,Logo,IconBtn} from './common'
import {Dock} from './dock'
import {Monitor,Assistant} from './right'
import {HostMenu,type HostMenuTarget} from './hostMenu'
import {downloadProfile,readProfile,type Profile,type SaveAction} from './hostProfile'
import {useLayout} from './layout'
import {HostDialog,Help,TaskDialog,Preferences,DeleteHost} from './dialogs'
import {command,forSystem,recipes,type Recipe} from './recipes'
import {aiMode,type AssistantTask,type TaskOptions} from './assistant'
import {applyTheme, asTheme, termTheme} from './theme'
import {EditorWindow} from './files'
import '@xterm/xterm/css/xterm.css'
import './style.css'

const isEditorView = new URLSearchParams(location.search).get('view') === 'editor'

const stored=read('options',{fontSize:14,blink:false,scrollback:5000,theme:'night' as const})
const initialOptions:Options={fontSize:stored.fontSize??14,blink:!!stored.blink,scrollback:stored.scrollback??5000,theme:asTheme(stored.theme)}
applyTheme(initialOptions.theme)
const hostsKey=api?'hosts':'browserHosts'
const pending=new WeakMap<Session,string>()
type ModalState={type:'delete';host:Host}|{type:'host';host?:Host;draft?:Profile;login?:boolean;authError?:string}|{type:'prefs';ai:boolean}|{type:'task';session:Session;recipe:Recipe;ai?:AssistantTask}|{type:'help'}|null
type View='monitor'|'ai'|'none'
type MenuItem=[string,()=>void,string?]

function Pane({s,visible,reconnect,onCommand,toast}:{s:Session;visible:boolean;reconnect:()=>void;onCommand:(line:string)=>void;toast:(m:string)=>void}){
  const ref=useRef<HTMLDivElement>(null)
  const [termMenu,setTermMenu]=useState<{x:number;y:number;text:string}|null>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    s.term.open(el)
    s.fit.fit()
    s.start(pending.get(s)||'')
    pending.delete(s)
    const dropMouse=attachLinuxMouse(s.term)
    let frame=0
    const fit=()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>{if(el.clientWidth>0&&el.clientHeight>0)s.fit.fit()})
    }
    const ro=new ResizeObserver(fit)
    ro.observe(el)
    window.addEventListener('resize',fit)
    return ()=>{dropMouse();ro.disconnect();window.removeEventListener('resize',fit);cancelAnimationFrame(frame);s.dispose()}
  },[s])
  useLayoutEffect(()=>{if(visible){s.fit.fit();s.term.focus()}},[visible,s])
  return <div className={'pane'+(visible?' onscreen':'')+(s.alternate?' alternate':'')}>
    <div className="tty" ref={ref} onContextMenu={e=>{
      e.preventDefault()
      e.stopPropagation()
      setTermMenu({x:e.clientX,y:e.clientY,text:s.term.getSelection()})
    }}/>
    {termMenu&&<TermMenu s={s} pos={termMenu} toast={toast} close={()=>setTermMenu(null)}/>}
    {s.state!=='ready'&&<div className="connection">
      {s.state==='closed'?<><Unplug size={16}/>连接已断开<button className="link" onClick={reconnect}><RotateCw size={15}/>重新连接</button></>:<><Loader2 className="spin" size={15}/>正在连接 {s.host.host}…</>}
    </div>}
    <CommandLine s={s} onCommand={onCommand}/>
  </div>
}

function TermMenu({s,pos,toast,close}:{s:Session;pos:{x:number;y:number;text:string};toast:(m:string)=>void;close:()=>void}){
  const ref=useRef<HTMLDivElement>(null)
  const picked=pos.text||s.term.getSelection()
  useLayoutEffect(()=>{
    const el=ref.current!
    const box=el.getBoundingClientRect()
    el.style.left=Math.max(8,Math.min(pos.x,window.innerWidth-box.width-8))+'px'
    el.style.top=Math.max(8,Math.min(pos.y,window.innerHeight-box.height-8))+'px'
  },[pos])
  useLayoutEffect(()=>{
    const outside=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))close()}
    window.addEventListener('pointerdown',outside,true)
    return ()=>window.removeEventListener('pointerdown',outside,true)
  },[close])
  return <div role="menu" ref={ref} className="hostMenu fileMenu" onContextMenu={e=>e.preventDefault()}>
    {!picked&&<div className="hostMenuTitle">{s.alternate
      ?'Vim 的 ggVG 高亮不能用于右键复制；可用 Ctrl+Shift+C 复制当前屏幕，或 Esc 后鼠标拖选'
      :'请先用鼠标拖选；无选区时 Ctrl+Shift+C 会复制当前屏幕'}</div>}
    <button role="menuitem" disabled={!picked} title={picked?'':'需要鼠标拖选的文本'} onClick={()=>{
      close()
      void clipWrite(picked).then(ok=>toast(ok?'已复制到剪贴板':'无法写入剪贴板'))
    }}><Copy/>复制选区</button>
    <button role="menuitem" onClick={()=>{
      close()
      const text=screenText(s.term)
      if(!text){toast('当前屏幕没有可复制内容');return}
      void clipWrite(text).then(ok=>toast(ok?'已复制当前屏幕':'无法写入剪贴板'))
    }}><Copy/>复制当前屏幕</button>
    <button role="menuitem" onClick={()=>{
      close()
      void clipRead().then(text=>{
        if(!text){toast('剪贴板为空');return}
        s.term.paste(text)
        s.term.focus()
      })
    }}><ClipboardPaste/>粘贴</button>
    <button role="menuitem" onClick={()=>{
      close()
      void clipRead().then(text=>{
        const plain=asPlain(text)
        if(!plain){toast('剪贴板为空');return}
        s.term.paste(plain)
        s.term.focus()
      })
    }}><RemoveFormatting/>纯文本粘贴</button>
  </div>
}

function CommandLine({s,onCommand}:{s:Session;onCommand:(line:string)=>void}) {
  const [value,setValue]=useState('')
  const [index,setIndex]=useState(-1)
  const draft=useRef('')
  const ready=s.state==='ready'
  useEffect(()=>{setValue('');setIndex(-1);draft.current=''},[s.id])
  function send(){
    if(!ready||s.alternate)return
    const line=value.replace(/\s+$/,'')
    s.remember(value)
    s.send(value+'\r')
    s.term.focus()
    if(line)onCommand(line)
    setValue('')
    setIndex(-1)
    draft.current=''
  }
  function history(step:-1|1){
    const list=s.history
    if(!list.length)return
    if(index<0)draft.current=value
    const next=index<0?(step<0?list.length-1:list.length):index+step
    if(next>=list.length){setIndex(-1);setValue(draft.current);return}
    setIndex(Math.max(0,next))
    setValue(list[Math.max(0,next)])
  }
  if(s.alternate)return null
  return <form className="cmdbar" onSubmit={e=>{e.preventDefault();send()}}>
    <span className="prompt" title={s.host.user+'@'+s.host.host}>{s.host.user}@{s.host.host}</span>
    <input aria-label="命令输入" disabled={!ready} value={value} autoComplete="off" spellCheck={false}
      placeholder={ready?'输入命令，Enter 发送，↑↓ 切换历史':'连接后可在此发送命令'}
      onChange={e=>setValue(e.target.value)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return
        if(e.key==='Escape'){e.preventDefault();s.term.focus()}
        else if(e.key==='ArrowUp'){e.preventDefault();history(-1)}
        else if(e.key==='ArrowDown'){e.preventDefault();history(1)}
        else if(e.ctrlKey&&e.shiftKey&&e.code==='KeyV'){
          e.preventDefault()
          void clipRead().then(text=>{if(text)setValue(v=>v+text)})
        }
      }}/>
    <IconBtn className="primary" label="发送命令" disabled={!ready} onClick={send}><SendHorizontal size={15}/></IconBtn>
  </form>
}

function App(){
  const [options,setOptions]=useState(initialOptions), [config,setConfig]=useState<AIConfig>({})
  const [hosts,setHosts]=useState<Host[]>(()=>read(hostsKey,[]))
  const [sessions,setSessions]=useState<Session[]>([])
  const [active,activate]=useState<string>(sessions[0]?.id)
  const [view,setView]=useState<View>('monitor'), [left,showLeft]=useState(true), [full,maximize]=useState(false)
  const [modal,show]=useState<ModalState>(null), [dock,tabTo]=useState(0)
  const layout=useLayout(left&&!full,full?'none':view,full?-1:dock)
  const [hostMenu,openHostMenu]=useState<HostMenuTarget|null>(null)
  const closeHostMenu=useCallback(()=>openHostMenu(null),[])
  const [query,filter]=useState(''),[folded,fold]=useState<string[]>([])
  const [menu,openMenu]=useState(''), [logs,setLogs]=useState<LogEntry[]>(()=>read('execLogs',[]))
  const [find,search]=useState(false),[match,matchTo]=useState(''),[miss,noMatch]=useState(false)
  const [message,say]=useState('')
  const toastTimer=useRef<number>(0)
  const [,render]=useReducer(n=>n+1,0)
  const input=useRef<HTMLInputElement>(null)
  const importer=useRef<HTMLInputElement>(null)
  const current=sessions.find(s=>s.id===active)
  const groups=Array.from(new Set(hosts.map(h=>h.group)))
  const searchHosts=hosts.filter(h=>[h.name,h.host,h.user,h.group].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const byHost=(h:Host)=>sessions.find(s=>s.host.id===h.id)
  const isOnline=(h?:Host)=>!!h&&sessions.some(s=>s.host.id===h.id && s.state!=='closed')
  const newHost=()=>show({type:'host'})
  const prefs=(ai=false)=>show({type:'prefs',ai})
  const help=()=>show({type:'help'})
  const closeModal=()=>{show(null);current?.term.focus()}
  function toast(msg:string){
    clearTimeout(toastTimer.current);say(msg)
    toastTimer.current=window.setTimeout(()=>say(''),3300)
  }
  function copyClip(){
    if(modal||document.querySelector('.veil'))return
    const node=document.activeElement as HTMLElement|null
    const field=node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement?node:null
    const inTerm=!!node?.closest?.('.xterm')
    if(field&&!field.closest('.cmdbar')&&!inTerm){
      const text=field.selectionStart!==field.selectionEnd?field.value.slice(field.selectionStart??0,field.selectionEnd??0):''
      if(text)void clipWrite(text).then(ok=>{if(!ok)toast('无法写入剪贴板')})
      return
    }
    const fromField=!!field?.closest('.cmdbar')&&field.selectionStart!==field.selectionEnd
    if(fromField){
      const text=field!.value.slice(field!.selectionStart??0,field!.selectionEnd??0)
      if(text)void clipWrite(text).then(ok=>{if(!ok)toast('无法写入剪贴板')})
      return
    }
    if(!current){toast('请先打开一个终端会话');return}
    // 优先鼠标选区；Vim ggVG 不是终端选区，此时回退复制当前屏幕，保证 Ctrl+Shift+C 可用
    const selected=current.term.getSelection()||(current.term.hasSelection()?current.picked:'')
    const picked=selected||screenText(current.term)
    if(!picked){toast('请先用鼠标拖选，或确认终端有可见内容');return}
    void clipWrite(picked).then(ok=>{
      if(!ok){toast('无法写入剪贴板');return}
      toast(selected?'已复制到剪贴板':'已复制当前屏幕')
    })
  }
  function pasteClip(){
    if(modal||document.querySelector('.veil'))return
    const node=document.activeElement as HTMLElement|null
    const field=node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement?node:null
    const inTerm=!!node?.closest?.('.xterm')
    if(field&&!field.closest('.cmdbar')&&!inTerm)return
    void clipRead().then(text=>{
      if(!text){toast('剪贴板为空');return}
      if(field?.closest('.cmdbar')){
        const start=field.selectionStart??field.value.length, end=field.selectionEnd??start
        field.setRangeText(text,start,end,'end')
        field.dispatchEvent(new Event('input',{bubbles:true}))
        return
      }
      if(current){current.term.paste(text);current.term.focus()}
    })
  }
  function switchTo(id:string){
    activate(id);search(false);matchTo('');noMatch(false)
    sessions.find(s=>s.id===id)?.term.focus()
  }
  function insert(h:Host,password=''){
    const old=byHost(h)
    const session=new Session(h,options)
    pending.set(session,password)
    const next=old?sessions.map(s=>s===old?session:s):[...sessions,session]
    setSessions(next);switchTo(session.id)
  }
  function connect(h:Host){
    const old=byHost(h)
    if(old&&old.state!=='closed'){switchTo(old.id);return}
    if(!api){toast('请在桌面端导入该主机后再连接');return}
    const authFail=!!(old&&old.state==='closed'&&isAuthFailure(old.failure))
    if(!h.remember||authFail){
      if(old&&authFail)old.authPrompted=true
      show({type:'host',host:h,login:true,authError:authFail?old!.failure:undefined})
      return
    }
    insert(h)
  }
  useEffect(()=>{
    if(modal||!api)return
    const s=current
    if(!s||s.state!=='closed'||s.authPrompted||!isAuthFailure(s.failure))return
    s.authPrompted=true
    show({type:'host',host:s.host,login:true,authError:s.failure})
  },[current,current?.state,current?.failure,modal])
  function removeTab(s:Session,force=false){
    if(!force&&s.state!=='closed'&&!confirm('断开 '+s.host.name+' 的 SSH 会话？'))return
    const next=sessions.filter(v=>v!==s)
    setSessions(next)
    if(current===s)switchTo(next[Math.max(0,sessions.indexOf(s)-1)]?.id)
  }
  function saveList(list:Host[]){
    try{localStorage.setItem(hostsKey,JSON.stringify(list))}
    catch{throw new Error('无法保存主机列表，请允许本地存储并检查可用空间后重试。')}
    setHosts(list)
  }
  function exportHost(h:Host){
    try{
      downloadProfile(h)
      toast('请在桌面端通过「文件 → 导入主机」打开下载的 JSON 文件')
    }catch{toast('主机已保存，导出失败，请检查浏览器下载权限')}
  }
  async function importHost(file:File){
    try{
      const draft=await readProfile(file)
      const existing=hosts.find(h=>h.host===draft.host&&h.port===draft.port&&h.user===draft.user&&h.auth===draft.auth)
      if(existing){
        showLeft(true);maximize(false);filter('');fold(prev=>prev.filter(g=>g!==existing.group))
        toast('该连接已保存为「'+existing.name+'」，可从主机列表打开')
        return
      }
      show({type:'host',draft})
    }catch(e){toast(errorText(e))}
  }
  function saveHost(h:Host,pw:string,action:SaveAction){
    const old=byHost(h)
    const list=hosts.some(a=>a.id===h.id)?hosts.map(a=>a.id===h.id?h:a):[...hosts,h]
    saveList(list)
    fold(folded.filter(g=>g!==h.group));filter('');show(null)
    if(action==='export')exportHost(h)
    else if(action==='connect'&&api)insert(h,pw)
    else {
      if(old){
        if(sameConnection(old.host,h))old.host=h
        else removeTab(old,true)
      }
      toast(api?'主机已保存':'主机已保存到本浏览器')
    }
  }
  async function removeHost(h:Host){
    await api?.credentials(h,'',false)
    saveList(hosts.filter(v=>v.id!==h.id))
    const old=byHost(h)
    if(old)removeTab(old,true)
    show(null)
    toast('已删除主机 '+h.name)
  }
  function run(recipe:Recipe,assistant?:TaskOptions){
    if(!current||current.state!=='ready'){toast('请先连接一台主机');return}
    const task=forSystem(recipe,current.hardware?.distro)
    const ai:AssistantTask|undefined=assistant&&{...assistant,mode:aiMode(task,current.aiFullAccess&&assistant.allowFull!==false)}
    show({type:'task',session:current,recipe:task,ai})
  }
  function sendLine(name:string,code:string){
    if(!current||current.state!=='ready'){toast('请先连接一台主机');return}
    if(current.alternate){toast('请先退出终端里的全屏程序，再发送命令');current.term.focus();return}
    current.remember(code)
    current.send(code+'\r')
    appendLog({host:current.host.name,name,time:new Date().toLocaleString(),status:'已发送',code})
    current.term.focus()
  }
  function appendLog(entry:LogEntry){
    setLogs(prev=>{
      const next=[entry,...prev].slice(0,200)
      // AI scripts can contain credentials. Only keep their text in memory.
      try{localStorage.setItem('execLogs',JSON.stringify(next.map(log=>log.ai&&log.recipe==='ai'?{...log,code:undefined}:log)))}catch{}
      return next
    })
  }
  function replay(entry:LogEntry){
    if(entry.recipe&&entry.recipe!=='custom'&&entry.recipe!=='ai'){
      const recipe=recipes.find(r=>r.id===entry.recipe)
      if(recipe){run(recipe,entry.ai?{mirror:entry.mirror}:undefined);return}
    }
    if(!entry.code?.trim()){toast('该记录没有可再次执行的命令');return}
    if(entry.recipe==='ai')run(command(entry.name,entry.code,true),{})
    else sendLine(entry.name,entry.code)
  }
  function toggleFind(){
    if(!current)return
    search(!find);noMatch(false)
    if(find){current.search.clearDecorations();current.term.focus()}
  }
  function lookup(v:string,prev=false) {
    matchTo(v)
    if(!current||!v){current?.term.clearSelection();noMatch(false);return}
    noMatch(!(prev?current.search.findPrevious(v):current.search.findNext(v)))
  }
  function clear(){
    if(!current)return
    if(!current.alternate)current.term.clear()
    current.term.focus()
  }
  function focusHost(){showLeft(true);maximize(false);requestAnimationFrame(()=>input.current?.focus())}
  function toggleAI(){maximize(false);setView(view==='ai'?'monitor':'ai')}
  const menus:Record<string,MenuItem[]>={
    文件:[['导入主机',()=>importer.current?.click()]],
    视图:[['主机列表',()=>{maximize(false);showLeft(!left)},left&&!full?'✓':''],['系统监控',()=>{maximize(false);setView(view==='monitor'?'none':'monitor')},view==='monitor'&&!full?'✓':''],
      ['AI 助手',toggleAI,view==='ai'&&!full?'✓':''],['专注模式',()=>maximize(!full),full?'✓':''],['重置面板尺寸',layout.reset]],
    帮助:[['使用帮助',help],['使用技巧',()=>{maximize(false);tabTo(5)}],['关于 Lantern SSH',help]]
  }
  sessions.forEach(s=>s.notify=render)
  useEffect(()=>{
    api?.aiConfig().then(setConfig).catch(e=>toast(errorText(e)))
  },[])
  useLayoutEffect(()=>api?.listen((id,event,data)=>sessions.find(s=>s.id===id)?.receive(event,data)),[sessions])
  useEffect(()=>{
    const press=(e:KeyboardEvent)=>{
      if(e.ctrlKey&&e.shiftKey&&(e.code==='KeyC'||e.code==='KeyV')&&!e.altKey&&!modal&&!document.querySelector('.veil')){
        const node=e.target as HTMLElement
        const field=node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement?node:null
        const inTerm=!!node.closest?.('.xterm')
        if(field&&!field.closest('.cmdbar')&&!inTerm)return
        e.preventDefault()
        e.stopPropagation()
        if(hostMenu)closeHostMenu()
        if(e.code==='KeyC')copyClip()
        else pasteClip()
        return
      }
      if(modal||document.querySelector('.veil'))return
      if(hostMenu){if(e.key==='Escape'||e.ctrlKey)closeHostMenu();return}
      if(e.key==='Escape'){
        openMenu('')
        if(find){e.preventDefault();toggleFind()}
        else if(full)maximize(false)
        return
      }
      if(!e.ctrlKey||e.altKey||e.metaKey||!e.shiftKey)return
      const fn=({KeyK:focusHost,KeyT:newHost,KeyF:toggleFind,KeyW:()=>current&&removeTab(current)} as Record<string,()=>void>)[e.code]
      if(fn){e.preventDefault();fn()}
    }
    window.addEventListener('keydown',press,true)
    const drop=api?.hotkey(action=>{
      if(action==='copy')copyClip()
      else if(action==='paste')pasteClip()
    })
    return ()=>{window.removeEventListener('keydown',press,true);drop?.()}
  })
  useEffect(()=>{document.getElementById('tab-'+active)?.scrollIntoView({block:'nearest',inline:'nearest'})},[active])
  function saveOptions(o:Options,c:AIConfig){
    const next={...o,theme:asTheme(o.theme)}
    setOptions(next);setConfig(c)
    localStorage.setItem('options',JSON.stringify(next))
    applyTheme(next.theme)
    sessions.forEach(s=>{
      if(c.base!==config.base||c.model!==config.model)s.aiFullAccess=false
      s.term.options={fontSize:next.fontSize,cursorBlink:next.blink,scrollback:next.scrollback,theme:termTheme(next.theme)}
      s.fit.fit()
    })
    closeModal()
  }
  const ready=current?.state==='ready'
  return <main onPointerDown={e=>{if(!(e.target as HTMLElement).closest('.menus'))openMenu('')}}>
    <input hidden type="file" accept=".json" ref={importer} onChange={e=>{
      const file=e.currentTarget.files?.[0]
      e.currentTarget.value=''
      if(file)void importHost(file)
    }}/>
    <header className="titlebar">
      <div className="brand"><img src="./lantern.svg"/>Lantern<span>SSH</span></div>
      <nav className="menus">
        {Object.entries(menus).map(([name,items])=><div key={name} onMouseEnter={()=>{if(menu)openMenu(name)}}>
          <button className={menu===name?'pressed':''} onClick={()=>openMenu(menu===name?'':name)}>{name}</button>
          {menu===name&&<div className="pop">{items.map(([label,fn,key])=><button key={label} onClick={()=>{openMenu('');fn()}}>{label}<kbd>{key}</kbd></button>)}</div>}
        </div>)}
      </nav>
      <div className="grow drag"/>
      <button className={'aiToggle'+(view==='ai'&&!full?' on':'')+(current?.aiFullAccess?' granted':'')} onClick={toggleAI}>
        <Sparkles size={16}/>AI 助手{current?.aiFullAccess&&' · 完全授权'}
      </button>
      <IconBtn label="设置" className="gear" onClick={()=>prefs()}><Settings size={18}/></IconBtn>
      {api&&<div className="win"><IconBtn label="最小化" onClick={()=>api!.window('min')}><Minus/></IconBtn><IconBtn label="最大化或还原" onClick={()=>api!.window('max')}><Square size={13}/></IconBtn><IconBtn label="退出" onClick={()=>api!.window('close')}><X/></IconBtn></div>}
    </header>
    <div className="workspace" style={layout.style}>
      {left&&!full&&<aside className="sidebar">
        <div className="sideTitle"><h3>主机列表</h3>
          <IconBtn label="折叠或展开所有分组" onClick={()=>fold(folded.length?[]:groups)}><ChevronsDownUp/></IconBtn>
          <IconBtn className="primary" label="新建连接" onClick={newHost}><Plus size={18}/></IconBtn>
        </div>
        <div className="hostSearch"><Search size={15}/><input aria-label="搜索主机" ref={input} placeholder="搜索主机" value={query} onChange={e=>filter(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&searchHosts[0])connect(searchHosts[0])}}/>
          {query?<IconBtn label="清空搜索" onClick={()=>filter('')}><X/></IconBtn>:<kbd>Ctrl K</kbd>}
        </div>
        <div className="tree" onScroll={closeHostMenu}>
          {groups.map(group=>{
            const items=searchHosts.filter(h=>h.group===group),hidden=!query&&folded.includes(group)
            return items.length?<div key={group} className="group">
              <button className="groupLabel" onClick={()=>fold(hidden?folded.filter(g=>g!==group):[...folded,group])}>
                {hidden?<ChevronRight/>:<ChevronDown/>}{hidden?<Folder/>:<FolderOpen/>}<span>{group}</span><small>{items.length}</small>
              </button>
              {!hidden&&items.map(h=>{
                const session=byHost(h)
                const expanded=hostMenu?.host.id===h.id
                return <div key={h.id} className={'host'+(session&&session===current?' active':'')+(expanded?' menuOpen':'')}
                  onContextMenu={e=>{
                    e.preventDefault()
                    openMenu('')
                    const trigger=e.currentTarget.querySelector<HTMLButtonElement>('.hostMore')!
                    const rect=trigger.getBoundingClientRect()
                    openHostMenu({host:h,x:e.clientX||rect.right+6,y:e.clientY||rect.top,trigger})
                  }}>
                  <button className="hostMain" onDoubleClick={()=>connect(h)}
                    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();connect(h)}}}
                    title={h.user+'@'+h.host+':'+h.port}>
                    <Logo name={h.os||session?.stats?.os||'ssh'} size={21}/>
                    <div><b>{h.name}</b><small>{h.host}</small></div>
                    <i className={'dot '+session?.state}/>
                  </button>
                  <IconBtn className="hostMore" label={h.name+' 的更多操作'} aria-haspopup="menu" aria-expanded={expanded}
                    aria-controls={expanded?'host-actions':undefined}
                    onClick={e=>{
                      const trigger=e.currentTarget
                      const rect=trigger.getBoundingClientRect()
                      openHostMenu(expanded?null:{host:h,x:rect.right+8,y:rect.top-5,trigger})
                    }}><Ellipsis size={17}/></IconBtn>
                </div>
              })}
            </div>:null
          })}
          {!searchHosts.length&&<Empty>{query?'未找到相关主机':<><Server size={24}/>暂无主机<button className="link" onClick={newHost}>新建连接</button></>}</Empty>}
        </div>
      </aside>}
      <div className="center">
        {layout.left}
        {layout.right}
        <div className="tabs">
          {!full&&<IconBtn className="sidebarToggle" label="切换主机列表" onClick={()=>showLeft(!left)}><PanelLeft/></IconBtn>}
          <div className="sessions">
            {sessions.map(s=><div id={'tab-'+s.id} key={s.id} className={'session'+(current===s?' chosen':'')} onMouseDown={e=>{if(e.button===1)removeTab(s)}}>
              <button onClick={()=>switchTo(s.id)}><i className={'dot '+s.state}/><span>{s.host.name}</span></button>
              <IconBtn label={'关闭 '+s.host.name} onClick={()=>removeTab(s)}><X size={14}/></IconBtn>
            </div>)}
          </div>
          <IconBtn label="新建 SSH 连接" onClick={newHost}><Plus size={18}/></IconBtn>
          <div className="grow"/>
          <IconBtn label="查找终端内容" onClick={toggleFind} disabled={!current}><Search/></IconBtn>
          <IconBtn label="清除回滚记录" onClick={clear} disabled={!current}><Trash2/></IconBtn>
          {!full&&view==='none'&&<IconBtn label="打开系统监控" onClick={()=>setView('monitor')}><PanelRight/></IconBtn>}
          <IconBtn label={full?'退出专注模式':'专注模式'} onClick={()=>maximize(!full)}>{full?<Minimize/>:<Maximize/>}</IconBtn>
        </div>
        <div className="terminal">
          {layout.bottom}
          {find&&<div className="find"><Search size={15}/><input autoFocus placeholder="查找…" value={match} onChange={e=>lookup(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')lookup(match,e.shiftKey)}}/>
            {miss&&<small>无匹配</small>}<IconBtn label="上一个" onClick={()=>lookup(match,true)}><ArrowUp/></IconBtn><IconBtn label="下一个" onClick={()=>lookup(match)}><ArrowDown/></IconBtn><IconBtn label="关闭查找" onClick={toggleFind}><X/></IconBtn>
          </div>}
          {sessions.map(s=><Pane key={s.id} s={s} visible={s===current} reconnect={()=>connect(s.host)} toast={toast}
            onCommand={line=>appendLog({host:s.host.name,name:line.slice(0,64),time:new Date().toLocaleString(),status:'已发送',code:line})}/>)}
          {!current&&<Empty><SquareTerminal size={46}/><h2>{api?'开始 SSH 会话':'管理主机资料'}</h2><p>{api?'连接后即可查看实时硬件数据和端口状态':'在浏览器中保存主机，导出后可在桌面端导入并连接'}</p>
            <button className="primary btn" onClick={newHost}><Plus size={16}/>新建连接</button></Empty>}
        </div>
        {!full&&<Dock s={current} peers={sessions.filter(s=>s!==current&&s.state==='ready')} logs={logs} tab={dock} change={tabTo} run={run} send={sendLine} replay={replay} toast={toast} record={appendLog}
          clearLogs={()=>{setLogs([]);try{localStorage.removeItem('execLogs')}catch{}}}/>}
      </div>
      {view==='monitor'&&!full&&<Monitor s={current} close={()=>setView('none')}/>}
      {(sessions.length?sessions:[undefined]).map(s=><div key={s?.id||'blank'} hidden={view!=='ai'||full||s!==current} className="aiwrap">
        <Assistant key={JSON.stringify([config.base,config.model])} s={s} close={()=>setView('monitor')} config={config} settings={()=>prefs(true)}
          run={s&&s===current&&s.state==='ready'&&view==='ai'&&!full&&!modal?run:undefined} toast={toast}/>
      </div>)}
    </div>
    <footer className="status">
      <span className={ready?'ok':''}><i className={'dot '+current?.state}/>{ready?'已连接':current?.state==='connecting'?'连接中':'未连接'}</span>
      {current&&<><span><ShieldCheck/>{current.host.user}@{current.host.host}:{current.host.port}</span>
        {ready&&current.stats&&<span><Signal/>{current.stats.latency} ms</span>}</>}
      <div className="grow"/>
      {current&&<><span>SSH2</span><span>UTF-8</span><span>xterm-256color</span><span>{current.term.cols} × {current.term.rows}</span></>}
      <button title="系统监控" onClick={()=>{maximize(false);setView(view==='monitor'?'none':'monitor')}}><Activity size={15}/></button>
    </footer>
    {hostMenu&&<HostMenu target={hostMenu} session={byHost(hostMenu.host)} close={closeHostMenu}
      exportProfile={!api?()=>exportHost(hostMenu.host):undefined}
      connect={()=>connect(hostMenu.host)} disconnect={()=>removeTab(byHost(hostMenu.host)!)}
      edit={()=>show({type:'host',host:hostMenu.host})}
      remove={()=>show({type:'delete',host:hostMenu.host})}
      copy={async()=>{
        toast(await clipWrite(hostMenu.host.host)?'已复制主机地址':'无法写入剪贴板')
      }}/>}
    {modal?.type==='host'&&<HostDialog initial={modal.host} draft={modal.draft} groups={groups} login={modal.login}
      authError={modal.authError} connected={isOnline(modal.host)} save={saveHost} remove={()=>show({type:'delete',host:modal.host!})} toast={toast} close={closeModal}/>}
    {modal?.type==='delete'&&<DeleteHost host={modal.host} connected={isOnline(modal.host)} remove={()=>removeHost(modal.host)} close={closeModal}/>} 
    {modal?.type==='prefs'&&<Preferences ai={modal.ai} config={config} options={options} save={saveOptions} toast={toast} close={closeModal}/>}
    {modal?.type==='task'&&<TaskDialog session={modal.session} recipe={modal.recipe} ai={modal.ai} toast={toast} close={closeModal} record={appendLog}/>}
    {modal?.type==='help'&&<Help close={closeModal}/>}
    {message&&<div className="toast">{message}</div>}
  </main>
}
document.fonts.load('14px "JetBrains Mono"').finally(()=>createRoot(document.getElementById('root')!).render(isEditorView?<EditorWindow/>:<App/>))

