import {useState,useRef,useEffect,useId,useLayoutEffect} from 'react'
import {Activity,ArrowDown,ArrowUp,ArrowUpRight,ChevronRight,CircuitBoard,Clock3,Copy,Cpu,HardDrive,MemoryStick,MonitorCog,Microchip,Network,PanelRightClose,Play,Plus,RotateCcw,SendHorizontal,Settings2,ShieldAlert,ShieldCheck,Sparkles,SquareTerminal,X} from 'lucide-react'
import {Empty,Modal,IconBtn,Logo,type Notify} from './common'
import {prettyTime,bytes,gb,api,clipWrite,errorText,type GPU,type AIConfig} from './types'
import {mirrors,type Recipe} from './recipes'
import {aiMode,commandResultMessage,modelReply,offline,type Part,type Reply,type TaskOptions,type TaskResult} from './assistant'
import {Markdown} from './markdown'
import type {Session} from './session'

type ChatMsg={role:'user';content:string}|{role:'result';content:string}|Reply
function askHistory(list:ChatMsg[]){
  return list.slice(-14).map(m=>({
    role:(m.role==='assistant'?'assistant':'user') as 'assistant'|'user',
    content:m.content
  }))
}

function Chart({series,max,shades}:{series:number[][];max:number;shades:string[]}){
  const id=useId()
  return <svg className="chart" viewBox="0 0 240 58" preserveAspectRatio="none">
    {[1,19,38,57].map(y=><path key={y} d={'M0 '+y+' H240'} stroke="currentColor" strokeDasharray="3 4"/>)}
    {series.map((values,i)=>{
      if(!values.length)return null
      const p=values.map((v,j)=>[values.length===1?237:240*j/(values.length-1),57-54*Math.min(1,v/(max||1))])
      if(p.length===1)return <circle key={i} cx={p[0][0]} cy={p[0][1]} r={2.5} fill={shades[i]}/>
      let d='M'+p[0].join(' ')
      for(let j=1;j<p.length;j++){
        const [x,y]=p[j], [px,py]=p[j-1]
        d+=' C'+(px+2.5)+' '+py+','+(x-2.5)+' '+y+','+x+' '+y
      }
      return <g key={i}>
        <defs><linearGradient id={id+i} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={shades[i]} stopOpacity=".28"/><stop offset="1" stopColor={shades[i]} stopOpacity=".015"/>
        </linearGradient></defs>
        <path d={d+' V58 H'+p[0][0]+' Z'} fill={'url(#'+id+i+')'}/>
        <path d={d} stroke={shades[i]} fill="none" strokeWidth="1.65" vectorEffect="non-scaling-stroke"/>
      </g>
    })}
  </svg>
}
function videoCards(s:Session){
  const cards=new Map<string,GPU>()
  for(const card of s.hardware?.video||[])cards.set(card.id,card)
  for(const card of s.stats?.gpu||[])cards.set(card.id,{...cards.get(card.id),...card})
  return [...cards.values()].sort((a,b)=>Number(a.usage==null)-Number(b.usage==null))
}
const vram=(g:GPU)=>g.used!=null&&g.total!=null?
  '显存 '+Math.round(g.used).toLocaleString()+' / '+Math.round(g.total).toLocaleString()+' MiB'+(g.total>0?' · '+Math.round(100*g.used/g.total)+'%':'') :''
const percent=(n:number|null|undefined)=>n==null?'未提供':n.toFixed(1)+'%'
function HardwareDetails({s,close}:{s:Session;close:()=>void}){
  const [secret,setSecret]=useState('')
  const [busy,setBusy]=useState(false)
  const [auth,request]=useState(false)
  const m=s.stats!,h=s.hardware,video=videoCards(s)
  const incomplete=!h?.memory.length||h.memory.some(d=>!d.model)
  async function refresh(admin=false){
    setBusy(true)
    await s.readHardware(admin?secret:undefined)
    setSecret('')
    setBusy(false)
    if(!s.hardwareError)request(false)
  }
  return <Modal title="设备详情" icon={<MonitorCog/>} close={close} wide lock={busy}>
    <div className="form deviceDetails">
      <div className="target"><Logo name={m.os} size={18}/><b>{s.host.name}</b>{m.os} · {h?.arch} · {h?.manager||'未检测到包管理器'}</div>
      <div className="deviceGroup">
        <h4><Cpu/>处理器 <span>{m.sampled?percent(m.cpu):'采样中'}</span></h4>
        <p>{h?.cpu||'系统未提供处理器型号'}</p>
        <small>{h?.cores?h.cores+' 核 · ':''}{m.cores} 逻辑 CPU · 内核 {m.kernel}</small>
      </div>
      <div className="deviceGroup">
        <h4><MemoryStick/>内存 <span>{gb(m.mem*m.memory/100)} / {gb(m.mem)} · {percent(m.memory)}</span></h4>
        {h?.memory.length?<div className="dimmTable">
          <div><span>插槽</span><span>容量</span><span>类型 / 速率</span><span>厂商 / 型号</span></div>
          {h.memory.map((d,i)=><div key={i}>
            <span>#{i+1} {d.slot}</span><span>{d.size||'未报告'}</span><span>{[d.type,d.speed].filter(Boolean).join(' ')||'未报告'}</span>
            <span>{[d.brand,d.model].filter(Boolean).join(' ')||'未报告'}</span>
          </div>)}
        </div>:<p>未获取到内存条信息。可尝试使用 sudo 读取 DMI，虚拟机可能未暴露这些数据。</p>}
        <small>内存占用按系统可用总量计算，插槽信息来自固件。</small>
      </div>
      <div className="deviceGroup">
        <h4><Microchip/>显卡和显示控制器</h4>
        {!video.length&&<p>系统未报告显卡，请检查 PCI 设备可见性、驱动及采集工具。</p>}
        {video.map(g=><div className="gpuDetail" key={g.id}><p>{g.name||'GPU '+g.id}</p>
          <small>{[g.id,'利用率 '+percent(g.usage),vram(g),g.temp!=null?g.temp+' °C':''].filter(Boolean).join(' · ')}</small></div>)}
      </div>
      {auth&&<label>sudo 密码<input type="password" autoComplete="new-password" value={secret} placeholder="仅用于本次硬件读取，免密 sudo 可留空" onChange={e=>setSecret(e.target.value)}/></label>}
      {s.hardwareError&&<p className="error">{s.hardwareError}</p>}
    </div>
    <footer>
      {(incomplete||auth)&&<button disabled={busy} className="link" onClick={()=>auth?refresh(true):request(true)}>{auth?'确认读取':'使用 sudo 读取内存型号'}</button>}
      <span className="grow"/>
      <button disabled={busy} className="btn" onClick={()=>refresh()}>{busy?'读取中…':'刷新清单'}</button>
      <button className="btn primary" disabled={busy} onClick={close}>完成</button>
    </footer>
  </Modal>
}

export function Monitor({s,close}:{s?:Session;close:()=>void}){
  const [details,setDetails]=useState(false)
  const m=s?.stats,h=s?.hardware
  const cards=s?videoCards(s):[]
  const models=[...new Set(h?.memory.map(d=>d.model).filter(Boolean))]
  const memorySummary=[...new Set(h?.memory.map(d=>[d.type,d.speed].filter(Boolean).join(' ')).filter(Boolean))].join(' / ')
  const history=(k:'cpu'|'memory'|'up'|'down')=>s!.samples.filter(p=>k==='memory'||p.sampled).map(v=>v[k])
  const gpuHistory=(id:string)=>s!.samples.map(p=>p.gpu.find(g=>g.id===id)?.usage).filter((v):v is number=>v!=null)
  return <aside className="right monitor">
    <header><Activity size={18} className="accent"/><h3>系统监控</h3>
      <button className="link detailsLink" disabled={!m||s?.state!=='ready'} onClick={()=>setDetails(true)}>设备详情</button>
      <IconBtn label="收起监控" onClick={close}><PanelRightClose/></IconBtn>
    </header>
    {!s||s.state!=='ready'||!m||s.monitorError ? <Empty><Activity size={32}/>{s?.monitorError || (s?.state==='ready'?'正在采集系统数据…':'连接主机后查看系统监控')}</Empty>:
    <div className="metrics">
      <section className="metric" style={{'--color':'#709bff'} as React.CSSProperties}>
        <h4><Cpu/>CPU 使用率<strong>{m.sampled?<>{m.cpu.toFixed(1)}<small>%</small></>:<small>采样中</small>}</strong></h4>
        <p className="modelName">{h?.cpu||(s.hardwareError?'硬件信息读取失败':h?'未报告型号':'正在读取型号…')}</p>
        <p>{h?.cores?h.cores+' 核 · ':''}{m.cores} 逻辑 CPU</p>
        {m.sampled&&<Chart series={[history('cpu')]} max={Math.max(55,...history('cpu'))} shades={['#6696ff']}/>}
      </section>
      <section className="metric" style={{'--color':'#46d6b2'} as React.CSSProperties}>
        <h4><MemoryStick/>内存使用率<strong>{m.memory.toFixed(1)}<small>%</small></strong></h4>
        {h&&<button className="modelName dimmSummary" onClick={()=>setDetails(true)} title={models.join(' / ')}>
          {h.memory.length?h.memory.length+' 条 · '+memorySummary:'查看内存型号'}{models.length>0&&<span>{models.join(' / ')}</span>}
        </button>}
        <p>{gb(m.mem*m.memory/100)} / {gb(m.mem)}</p>
        <Chart series={[history('memory')]} max={Math.max(76,...history('memory'))} shades={['#39cda5']}/>
      </section>
      {cards.filter((g,i)=>g.usage!=null||g.total!=null||i===0).map(g=>{
        const load=gpuHistory(g.id)
        return <section key={g.id} className="metric gpu">
          <h4><Microchip/>GPU</h4>
          <p className="modelName">{g.name||'GPU '+g.id}{g.temp!=null?' · '+g.temp+' °C':''}</p>
          <p className="gpuLoad">计算占用<strong>{g.usage!=null?<>{g.usage}<small>%</small></>:<small>未提供</small>}</strong></p>
          {load.length>0&&<Chart series={[load]} max={Math.max(55,...load)} shades={['#b595ff']}/>}
          {g.used!=null&&g.total!=null&&g.total>0&&<>
            <p>{vram(g)}</p>
            <div className="meter"><i style={{width:Math.min(100,100*g.used/g.total)+'%'}}/></div>
          </>}
        </section>
      })}
      {h&&!cards.length&&<div className="noGpu">未检测到可读取的显卡</div>}
      <section className="metric drive" style={{'--color':'#f3b569'} as React.CSSProperties}>
        <h4><HardDrive/>磁盘使用率<strong>{m.disk.toFixed(1)}<small>%</small></strong></h4>
        <p>{gb(m.space*m.disk/100)} / {gb(m.space)}</p>
        <div className="meter"><i style={{width:m.disk+'%'}}/></div>
      </section>
      <section className="metric network">
        <h4><Network/>网络流量</h4>
        {m.sampled?<><div className="speeds"><span><ArrowDown/>{bytes(m.down)}/s</span><span><ArrowUp/>{bytes(m.up)}/s</span></div>
        <Chart series={[history('down'),history('up')]} max={Math.max(100,...history('down'),...history('up'))*1.1} shades={['#6099ff','#ab8af9']}/></>:<p>等待下一次采样…</p>}
      </section>
      <section className="sysmeta">
        <div><Logo name={m.os} size={16}/><span>{m.os}</span></div>
        <div><CircuitBoard size={16}/><span title={m.kernel}>{m.kernel}</span></div>
        <div><Clock3 size={16}/><span>运行 {prettyTime(m.uptime)}</span></div>
      </section>
    </div>}
    {details&&s?.state==='ready'&&m&&<HardwareDetails s={s} close={()=>setDetails(false)}/>}
  </aside>
}

type ChatProps={s?:Session;config:AIConfig;close:()=>void;settings:()=>void;run?:(r:Recipe,options:TaskOptions)=>void;toast:Notify}
export function Assistant({s,config,close,settings,run,toast}:ChatProps){
  const [messages,update]=useState<ChatMsg[]>([])
  const messagesRef=useRef(messages)
  const activeRun=useRef(run)
  const busy=useRef(false)
  useLayoutEffect(()=>{
    activeRun.current=run
    return ()=>{activeRun.current=undefined}
  },[run])
  useLayoutEffect(()=>{messagesRef.current=messages},[messages])
  const full=!!s?.aiFullAccess
  const [input,setInput]=useState('')
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const scroll=useRef<HTMLDivElement>(null)
  const editor=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{scroll.current?.scrollTo(0,scroll.current.scrollHeight)},[messages,loading,error])
  function revise(i:number,j:number,changes:Partial<Part>){
    const next=messagesRef.current.map((m,index)=>index===i&&m.role==='assistant'
      ?{...m,parts:m.parts.map((part,k)=>j===k?{...part,...changes}:part)}:m)
    update(next)
    return next
  }
  function waitUntilClear(ms=800){
    return new Promise<void>(resolve=>{
      const start=Date.now()
      const tick=()=>{
        if(!document.querySelector('.veil')||Date.now()-start>ms)resolve()
        else requestAnimationFrame(tick)
      }
      tick()
    })
  }
  function tryAuto(list:ChatMsg[],answer:Reply){
    const j=answer.automatic
    if(j===undefined||!run||!activeRun.current)return
    void waitUntilClear().then(()=>{
      if(!activeRun.current||document.querySelector('.veil'))return
      execute(list.length-1,j,answer.parts[j].task!)
    })
  }
  async function continueAgent(previous:ChatMsg[],task:Recipe,result:TaskResult){
    if(!config.base||!api||result.status==='已取消'||busy.current)return
    busy.current=true
    setLoading(true);setError('')
    const notice=commandResultMessage(task,result)
    const list:ChatMsg[]=[...previous,{role:'result',content:notice}]
    update(list)
    try{
      const answer=modelReply(await api.ask(askHistory(list)))
      const next=[...list,answer]
      update(next)
      tryAuto(next,answer)
    }catch(e){setError(errorText(e))}
    finally{busy.current=false;setLoading(false)}
  }
  function execute(i:number,j:number,task:Recipe,mirror?:string){
    activeRun.current?.(task,{allowFull:full,mirror,onResult:({edited,mirror:selected,...result})=>{
      const nextTask=edited?{...task,code:edited}:task
      const changes:Partial<Part>={result}
      if(selected)changes.mirror=selected
      if(edited){changes.text=edited;changes.task=nextTask}
      const revised=revise(i,j,changes)
      void continueAgent(revised,nextTask,result)
    }})
  }
  async function send(text:string){
    if(!text.trim()||loading||busy.current)return
    const list:ChatMsg[]=[...messages,{role:'user',content:text.trim()}]
    setInput('');update(list);setLoading(true);setError('');busy.current=true
    try {
      const answer=config.base&&api
        ?modelReply(await api.ask(askHistory(list)))
        :offline(text,s?.stats)
      const next=[...list,answer]
      update(next)
      tryAuto(next,answer)
    } catch(e){setError(errorText(e));setInput(text);update(messages)}
    finally{busy.current=false;setLoading(false)}
  }
  function attach(text:string){
    setInput(v=>(v+'\n'+text).trim().slice(0,12000))
    editor.current?.focus()
    toast('已加入输入框，请检查并移除敏感信息后发送')
  }
  return <aside className="right assistant">
    <header><Sparkles className="accent" size={18}/><h3>AI 助手</h3>
      <IconBtn label="清空对话" disabled={loading} onClick={()=>{update([]);setError('')}}><RotateCcw/></IconBtn>
      <IconBtn label="模型设置" onClick={settings}><Settings2/></IconBtn>
      <IconBtn label="关闭 AI 助手" onClick={close}><X/></IconBtn>
    </header>
    <div className="conversation" ref={scroll}>
      {!messages.length&&<div className="intro">
        <div className="spark"><Sparkles size={26}/></div>
        <h2>有什么可以帮你？</h2>
        <p>{config.base?'可以提问，也可以让我下载文件、安装运行环境或排查问题。AI 任务的命令和输出会自动发送给模型，请避免包含密码和密钥。':'当前使用本地规则，支持软件安装、开发环境、网络下载和常见排查。接入模型后可分步完成更复杂的部署。'}</p>
        {!config.base&&<button className="link" onClick={settings}>配置 AI 模型 <ArrowUpRight size={15}/></button>}
        {['帮我安装 Docker','安装开发环境','下载 https://example.com/app.tar.gz','排查端口占用'].map(x=><button className="question" key={x} onClick={()=>setInput(x)}>{x}<ChevronRight size={15}/></button>)}
      </div>}
      {messages.map((m,i)=>m.role==='result'?<div key={i} className="message result">
        <small>已向模型发送执行结果</small>
        <details><summary>查看回传内容</summary><pre>{m.content}</pre></details>
      </div>:
      <div key={i} className={'message '+m.role}>
        {m.role==='user'?m.content:m.parts.map(({text,code,task,result,mirror},j)=>{
          if(!code&&!task)return <Markdown key={j} text={text} toast={toast}/>
          const review=task&&aiMode(task,full)==='review'
          return <div className="codebox" key={j}>
            {code?<pre>{text}</pre>:<b>{task?.title}</b>}
            {task?.id==='mirror'&&<select aria-label="目标镜像" value={mirror||''} onChange={e=>revise(i,j,{mirror:e.target.value})}>
              <option value="">选择目标镜像</option>
              {Object.entries(mirrors).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>}
            <div>
              {code&&<IconBtn label="复制代码" onClick={()=>void clipWrite(text).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))}><Copy/></IconBtn>}
              {result&&<small className={result.status==='完成'?'ok':result.status==='失败'?'danger':'muted'}>{result.status}</small>}
              {task&&s?.state==='ready'&&<button className="link" disabled={!run||loading||busy.current||(task.id==='mirror'&&!mirror)}
                onClick={()=>execute(i,j,task,mirror)}>{review?<ShieldCheck size={14}/>:<Play size={13}/>}
                {review?'预览执行':result?'再次执行':'直接执行'}</button>}
            </div>
            {result&&<details open={!result.output}>
              <summary>执行输出</summary><pre>{result.output||'(无输出)'}</pre>
              {!!result.output&&<button className="link" onClick={()=>attach(result.output!)}>添加到输入框</button>}
            </details>}
          </div>
        })}
      </div>)}
      {loading&&<p className="muted">正在分析…</p>}{error&&<p className="error">{error}</p>}
    </div>
    <div className={'aiPermission'+(full?' granted':'')}>
      {full?<ShieldAlert size={16}/>:<ShieldCheck size={16}/>}
      <span>{(()=>{
        if(s?.state!=='ready')return '连接主机后可执行任务'
        const p=s.privilege
        const who=p.ready?(p.root?`${p.user} · root`:p.sudo?`${p.user} · 免密 sudo`:p.user):s.host.user
        if(full)return `${who} · 已完全授权，可直接改删数据`
        if(p.root||p.sudo)return `${who} · 管理命令可自动提权，敏感操作仍需确认`
        return `${who} · 敏感操作需确认；无免密 sudo 时需在终端输入口令`
      })()}</span>
      <label title="仅本次 SSH 连接有效。允许 AI 跳过所有操作确认，包括安装、提权和删除。">
        <input type="checkbox" disabled={s?.state!=='ready'} checked={full}
          onChange={e=>{if(s){s.aiFullAccess=e.target.checked;s.notify()}}}/>完全授权
      </label>
    </div>
    <div className="composer">
      <button className="attach" disabled={!s} onClick={()=>s&&attach(s.context())}><Plus size={14}/><SquareTerminal size={15}/>添加终端内容</button>
      <textarea ref={editor} placeholder="描述问题或粘贴报错…" value={input} maxLength={12000} onChange={e=>setInput(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send(input)}}}/>
      <div><button className="muted model" onClick={settings}>{config.model||'本地规则'}</button>
        <IconBtn label="发送" className="primary" disabled={!input.trim()||loading} onClick={()=>send(input)}><SendHorizontal/></IconBtn></div>
    </div>
  </aside>
}
