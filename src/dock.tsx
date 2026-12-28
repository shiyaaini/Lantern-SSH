import {useState} from 'react'
import {ChevronDown,ChevronUp,FolderOpen,History,Lightbulb,ListTree,Play,SquareTerminal,Zap,Copy,Plus,X,Network} from 'lucide-react'
import {Empty,IconBtn,Logo,Modal,type Notify} from './common'
import {clipWrite,read,type LogEntry} from './types'
import type {Session} from './session'
import {installRecipes,powerRecipes,snippetGroups,type Recipe} from './recipes'
import {Files} from './files'
import {Ports} from './ports'
import {Processes} from './processes'
import {Tips} from './tips'

export type Run=(recipe:Recipe)=>void
function Snippets({send,toast}:{send:(name:string,code:string)=>void;toast:Notify}){
  const [user,update]=useState<string[][]>(()=>read('commands',[]))
  const [group,setGroup]=useState(user.length?'mine':snippetGroups[0].id)
  const [add,setAdd]=useState(false),[name,setName]=useState(''),[text,setText]=useState('')
  function save(values:string[][]){localStorage.setItem('commands',JSON.stringify(values));update(values)}
  const mine=group==='mine'
  const builtin=snippetGroups.find(g=>g.id===group)
  const rows=mine?user.map(([name,code])=>({name,code,hint:undefined as string|undefined})):builtin?.items||[]
  return <div className="cmdGroups">
    <nav className="tipsNav" aria-label="命令分类">
      <button className={mine?'chosen':''} onClick={()=>setGroup('mine')}>我的命令</button>
      {snippetGroups.map(g=><button key={g.id} className={g.id===group?'chosen':''} onClick={()=>setGroup(g.id)}>{g.label}</button>)}
    </nav>
    <div className="snippets">
      {mine&&<button className="link" onClick={()=>setAdd(true)}><Plus size={15}/>添加命令</button>}
      {(group==='docker'||group==='file')&&<p className="hint">需要路径或名称的命令会在终端里提示输入，填完后回车执行。</p>}
      {rows.map((item,i)=><div key={item.name+i} className="snippet">
        <button onClick={()=>send(item.name,item.code)} title={item.hint}><Play size={14}/>{item.name}</button>
        <code title={item.code}>{item.code}</code>
        <IconBtn label="复制命令" onClick={()=>void clipWrite(item.code).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))}><Copy/></IconBtn>
        {mine&&<IconBtn label="移除命令" onClick={()=>{if(confirm('移除此命令？'))save(user.filter((_,j)=>i!==j))}}><X/></IconBtn>}
      </div>)}
      {!rows.length&&<Empty>{mine?'还没有自定义命令，可点左上角添加。':'该分类暂无命令'}</Empty>}
    </div>
    {add&&<Modal title="添加常用命令" close={()=>setAdd(false)}><form onSubmit={e=>{e.preventDefault();save([[name,text],...user]);setAdd(false);setText('');setName('');setGroup('mine')}}>
      <div className="form"><label>名称<input required autoFocus value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>命令<textarea required value={text} onChange={e=>setText(e.target.value)} className="script"/></label>
      <p className="hint">命令以明文保存在本机，请勿填写密码或密钥。</p></div>
      <footer><button className="btn primary" disabled={!name.trim()||!text.trim()}>保存</button></footer></form></Modal>}
  </div>
}
export const dockTabs=[
  {title:'快捷操作',Icon:Zap},{title:'文件管理',Icon:FolderOpen},{title:'常用命令',Icon:SquareTerminal},{title:'执行记录',Icon:History},{title:'端口管理',Icon:Network},{title:'使用技巧',Icon:Lightbulb},{title:'进程',Icon:ListTree}
]
export function Dock({s,peers=[],tab,change,logs,run,send,replay,toast,record,clearLogs}:{
  s?:Session;peers?:Session[];record:(entry:LogEntry)=>void;tab:number;change:(v:number)=>void;logs:LogEntry[];run:Run;send:(name:string,code:string)=>void;replay:(entry:LogEntry)=>void;toast:Notify;clearLogs:()=>void
}){
  const [more,setMore]=useState(false)
  const tools=[...installRecipes.slice(0,5),{id:'more',title:'更多工具'}]
  const history:LogEntry[]=s&&s.history.length?s.history.slice().reverse().filter(code=>!logs.some(log=>log.code===code)).map(code=>({
    host:s.host.name,name:code.slice(0,64),time:'',status:'命令栏',code
  })):[]
  const entries=[...logs,...history]
  return <section className={'dock'+(tab<0?' shrunk':'')+(tab===1||tab===2||tab===3||tab===5||tab===6?' expanded':'')}>
    <div className="dockbar">
      {[0,1,6,4,2,3,5].map(i=>{const {title,Icon}=dockTabs[i];return <button className={tab===i?'selected':''} key={title} onClick={()=>change(tab===i?-1:i)}><Icon size={16}/>{title}</button>})}
      <div className="grow"/>
      {tab===3&&!!logs.length&&<button className="link" onClick={clearLogs}>清空记录</button>}
      <IconBtn label={tab===-1?'展开':'收起'} onClick={()=>change(tab===-1?0:-1)}>{tab===-1?<ChevronUp/>:<ChevronDown/>}</IconBtn>
    </div>
    {tab===0&&<div className="quick">
      {powerRecipes.map(r=><button key={r.id} className={'power '+r.id} onClick={()=>run(r)}>
        <Logo name={r.id} size={31}/><span>{r.title}</span>
      </button>)}
      {tools.map((r,i)=><button key={r.id} onClick={()=>i===5?setMore(true):run(installRecipes[i])}>
        <Logo name={r.id} size={31}/><span>{r.title}</span>
      </button>)}
    </div>}
    {tab===1&&(s?.state==='ready'?<Files s={s} peers={peers} key={s.id} toast={toast} record={record}/>:<Empty>请先连接主机</Empty>)}
    {tab===6&&(s?.state==='ready'?<Processes s={s} key={s.id} toast={toast} record={record}/>:<Empty>连接主机后可查看和结束进程</Empty>)}
    {tab===4&&(s?.state==='ready'?<Ports s={s} key={s.id} toast={toast} record={record}/>:<Empty>连接主机后可查看监听端口和入站规则</Empty>)}
    {tab===2&&<Snippets send={send} toast={toast}/>}
    {tab===5&&<Tips toast={toast}/>}
    {tab===3&&(entries.length?<div className="logs">{entries.map((log,i)=>{
      const runnable=!!(log.code||(log.recipe&&log.recipe!=='custom'&&log.recipe!=='ai'))
      const text=log.code||log.name
      return <div key={log.time+log.name+i}>
        <button disabled={!runnable} title={runnable?'再次执行':'该记录没有可执行命令'} onClick={()=>replay(log)}>
          <Play size={14}/>{log.name}
        </button>
        <code title={text}>{text}</code>
        <span>{log.host}</span>
        <time>{log.time}</time>
        <em className={log.status.endsWith('失败')?'danger':''}>{log.status}</em>
        {log.code&&<IconBtn label="复制命令" onClick={()=>void clipWrite(log.code!).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))}><Copy/></IconBtn>}
      </div>
    })}</div>:<Empty><History size={24}/>还没有执行记录<p>命令栏、常用命令和快捷操作的历史会出现在这里，点击即可再次运行。</p></Empty>)}
    {more&&<Modal title="更多工具" close={()=>setMore(false)}><div className="moretools">
      {installRecipes.slice(5).map(r=><button key={r.id} onClick={()=>{setMore(false);run(r)}}><Logo name={r.id}/>{r.title}</button>)}
    </div></Modal>}
  </section>
}
