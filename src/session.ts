import {Terminal} from '@xterm/xterm'
import {FitAddon} from '@xterm/addon-fit'
import {SearchAddon} from '@xterm/addon-search'
import {Unicode11Addon} from '@xterm/addon-unicode11'
import type {EventName, Host, Stats, Options, Hardware, PortReport} from './types'
import {api, clipRead, clipWrite, errorText, read} from './types'
import {asTheme, termTheme} from './theme'

export function newTerm(options:Options) {
  const t = new Terminal({
    fontFamily:'"JetBrains Mono", Consolas, "Microsoft YaHei", monospace', fontSize:options.fontSize,
    lineHeight:1.2, fontWeight:400, fontWeightBold:700, scrollback:options.scrollback,
    cursorStyle:'block',cursorBlink:options.blink,cursorInactiveStyle:'outline', allowProposedApi:true,
    convertEol:false,scrollOnUserInput:true,smoothScrollDuration:0,
    // Vim Visual（ggVG）等反色/浅底高亮时，强制抬升前景对比，避免浅字叠浅底看不见
    minimumContrastRatio:7,
    altClickMovesCursor:true,macOptionIsMeta:true,rightClickSelectsWord:false,
    wordSeparator:' ()[]{}\'"`',rescaleOverlappingGlyphs:true,ignoreBracketedPasteMode:false,
    theme:termTheme(asTheme(options.theme))
  })
  t.loadAddon(new Unicode11Addon())
  t.unicode.activeVersion='11'
  // 远程 Vim / tmux 通过 OSC 52 写入本机剪贴板（如 "+y）
  t.parser.registerOscHandler(52, data=>{
    const parts=data.split(';')
    const payload=parts.length>=2?parts.slice(1).join(';'):''
    if(!payload||payload==='?'||payload==='!')return true
    try{
      const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0))
      const text=new TextDecoder().decode(bytes)
      if(text)void clipWrite(text)
    }catch{/* ignore malformed OSC 52 */}
    return true
  })
  t.attachCustomKeyEventHandler(e=>{
    if(e.isComposing)return false
    const copy=(e.ctrlKey&&e.shiftKey&&e.code==='KeyC')||(e.ctrlKey&&!e.shiftKey&&e.code==='Insert')
    const paste=(e.ctrlKey&&e.shiftKey&&e.code==='KeyV')||(e.shiftKey&&!e.ctrlKey&&e.code==='Insert')
    if(!copy&&!paste)return true
    e.preventDefault()
    if(e.type==='keydown'&&!e.repeat){
      if(copy){
        const text=t.getSelection()||screenText(t)
        if(text)void clipWrite(text)
      }
      if(paste)void clipRead().then(text=>{if(text)t.paste(text)})
    }
    return false
  })
  return t
}

/** 当前可视区域文本（Vim 可视高亮不是终端选区，快捷键复制时作为回退） */
export function screenText(term:Terminal){
  const buf=term.buffer.active
  const lines:string[]=[]
  for(let i=0;i<term.rows;i++)lines.push(buf.getLine(buf.viewportY+i)?.translateToString(true)??'')
  return lines.join('\n').replace(/\s+$/,'')
}
export function attachLinuxMouse(t:Terminal){
  let primary=''
  const pick=()=>{if(t.hasSelection())primary=t.getSelection()}
  t.onSelectionChange(pick)
  const el=t.element
  if(!el)return ()=>{}
  const down=(e:MouseEvent)=>{if(e.button===1)e.preventDefault()}
  const up=(e:MouseEvent)=>{
    if(e.button!==1)return
    e.preventDefault()
    const text=primary||t.getSelection()
    if(text)t.paste(text)
  }
  el.addEventListener('mousedown',down)
  el.addEventListener('mouseup',up)
  return ()=>{el.removeEventListener('mousedown',down);el.removeEventListener('mouseup',up)}
}
// X10 mouse packets include bytes that must not be re-encoded as UTF-8.
export function bindInput(t:Terminal,id:string,enabled:()=>boolean,task=false){
  t.onData(data=>{if(enabled())api?.input(id,data,task)})
  t.onBinary(data=>{
    if(enabled())api?.input(id,Uint8Array.from(data,c=>c.charCodeAt(0)),task)
  })
}
export class Session {
  id=crypto.randomUUID()
  term:Terminal
  fit=new FitAddon()
  search=new SearchAddon()
  state:'connecting'|'ready'|'closed'='connecting'
  aiFullAccess=false
  alternate=false
  samples:Stats[]=[]
  failure=''
  /** 认证失败后是否已弹出过重新登录窗口，避免重复打扰 */
  authPrompted=false
  monitorError=''
  hardware?:Hardware
  hardwareError=''
  ports?:PortReport
  job?: (event:string, data:any)=>void
  notify=()=>{}
  history:string[]
  picked=''
  /** 文件管理当前目录，供跨服务器复制时作为默认目标 */
  fileDir=''
  constructor(public host:Host,options:Options) {
    this.history=read('cmdhist-'+host.id,[] as string[]).slice(-200)
    this.term=newTerm(options)
    this.term.loadAddon(this.fit)
    this.term.loadAddon(this.search)
    this.term.onSelectionChange(()=>{if(this.term.hasSelection())this.picked=this.term.getSelection()})
    this.term.onResize(({cols,rows})=>{
      api?.resize(this.id,cols,rows)
      this.notify()
    })
    bindInput(this.term,this.id,()=>this.state==='ready')
    this.term.buffer.onBufferChange(buffer=>{
      this.alternate=buffer.type==='alternate'
      this.notify()
    })
  }
  start(password:string) {
    api?.connect(this.id,this.host,password,this.term.cols,this.term.rows)
      .catch(e=>this.receive('closed',errorText(e)))
  }
  send(data:string) {
    if(this.state==='ready') api?.input(this.id,data)
  }
  remember(line:string) {
    const command=line.replace(/\s+$/,'')
    if(!command || this.history.at(-1)===command) return
    this.history=[...this.history.slice(-199),command]
    try{localStorage.setItem('cmdhist-'+this.host.id,JSON.stringify(this.history))}catch{}
  }
  async readHardware(secret?:string){
    try{
      this.hardware=await api!.inspect(this.id,'hardware',secret)
      this.hardwareError=''
    }catch(e){this.hardwareError=errorText(e)}
    this.notify()
  }
  get stats(){return this.samples.at(-1)}
  /** 当前 SSH 登录账户：root / 免密 sudo / 普通用户 */
  get privilege(){
    const m=this.stats
    if(!m)return {user:this.host.user,root:false,sudo:false,ready:false}
    return {user:m.user||this.host.user,root:!!m.root,sudo:!!m.sudo,ready:true}
  }
  /** 提权参数：root 不需要；免密 sudo 传空串；否则需人工口令 */
  elevation(needAdmin=true){
    if(!needAdmin)return undefined
    const p=this.privilege
    if(p.root)return undefined
    if(p.sudo)return ''
    return null
  }
  receive(type:EventName, data:any){
    switch(type){
      case 'ready': this.state='ready';void this.readHardware();break
      case 'closed':
        this.aiFullAccess=false
        this.state='closed';this.failure=data
        if(this.job)this.job('exit',{code:null})
        this.term.writeln('\r\n\x1b[91mSSH · '+data+'\x1b[0m')
        break
      case 'monitorError': this.monitorError=data;break
      case 'stats': this.samples=[...this.samples.slice(-39),data];this.monitorError='';break
      case 'data': this.term.write(data);return
      case 'file': return
      default: this.job?.(type,data);return
    }
    this.notify()
  }
  context(){
    const t=this.term
    if (t.hasSelection()) return t.getSelection().slice(-4000)
    const b=t.buffer.active
    const lines=[]
    for(let i=Math.max(0,b.baseY+b.cursorY-24);i<=b.baseY+b.cursorY;i++) lines.push(b.getLine(i)?.translateToString(true))
    return lines.join('\n').slice(-4000)
  }
  dispose() {
    this.notify=()=>{}
    void api?.disconnect(this.id)
    this.term.dispose()
  }
}

