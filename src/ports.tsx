import {useState,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {AlertTriangle,Check,KeyRound,LockKeyhole,Network,Plus,RefreshCw,Search,ShieldCheck} from 'lucide-react'
import {api,errorText,type Change,type PortReport,type Protocol,type LogEntry} from './types'
import {Empty,Modal,IconBtn,type Notify} from './common'
import type {Session} from './session'

type Row={port:number;protocol:Protocol;addresses:string[];processes:string[];actions:Set<string>}
type Editor={kind:'read'}|{kind:'enable'}|{kind:'rule';port?:number;protocol?:Protocol;operation:'allow'|'deny'}
type Props={s:Session;toast:Notify;record:(entry:LogEntry)=>void}
const managers={ufw:'UFW',firewalld:'firewalld',none:'未检测到 UFW 或 firewalld'}
const status={active:'已启用',inactive:'未启用',restricted:'需要权限',unknown:'状态未知'}

function portRows(report:PortReport,zone:string){
  const rows=new Map<string,Row>()
  function get(port:number,protocol:Protocol){
    const id=protocol+port
    if(!rows.has(id))rows.set(id,{port,protocol,addresses:[],processes:[],actions:new Set()})
    return rows.get(id)!
  }
  for(const l of report.listeners){
    const row=get(l.port,l.protocol)
    if(!row.addresses.includes(l.address))row.addresses.push(l.address)
    if(l.process&&!row.processes.includes(l.process))row.processes.push(l.process)
  }
  for(const rule of report.rules){
    if(rule.zone!==zone)continue
    const protocols:Protocol[]=rule.protocol==='both'?['tcp','udp']:[rule.protocol]
    for(const protocol of protocols)get(rule.port,protocol).actions.add(rule.scope?'scoped':rule.operation)
  }
  return Array.from(rows.values()).sort((a,b)=>a.port-b.port||a.protocol.localeCompare(b.protocol))
}
function actionLabel(row:Row,r:PortReport){
  const a=row.actions
  if(!a.size)return r.state==='restricted'?'需授权读取':r.state==='active'?'无单端口规则':r.state==='inactive'?'未启用':'未知'
  const label=a.has('scoped')||a.has('limit')||a.size>1?'条件规则':a.has('allow')?'放行':'拒绝'
  return (r.state==='inactive'?'预置 · ':'')+label
}

export function Ports({s,record,toast}:Props){
  const [result,update]=useState(s.ports)
  const [zone,selectZone]=useState(s.ports?.defaultZone||'')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [filter,search]=useState(''),[show,setShow]=useState('all')
  const [editor,setEditor]=useState<Editor>()
  function accept(info:PortReport){
    s.ports=info
    update(info)
    setError('')
    selectZone(z=>info.zones.some(v=>v.name===z)?z:info.defaultZone)
  }
  async function refresh(secret?:string){
    setError('');setBusy(true)
    try{
      let info=await api!.inspect(s.id,'ports',secret)
      // 已探测到免密 sudo 时自动提权，避免再弹口令框
      if(info.state==='restricted'&&secret===undefined&&s.privilege.sudo){
        info=await api!.inspect(s.id,'ports','')
      }
      if(secret!==undefined && info.state==='restricted')throw Error('权限不足，未能读取完整规则')
      accept(info)
    }catch(e){
      if(secret!==undefined)throw e
      setError(errorText(e))
    }finally{setBusy(false)}
  }
  useEffect(()=>{if(!s.ports?.elevated||s.ports.root||s.privilege.sudo)void refresh()},[s])
  if(!result)return <Empty>{error||'正在读取主机的监听端口和防火墙规则…'}{error&&<button className="link" onClick={()=>refresh()}>重试</button>}</Empty>
  const r=result
  const canEdit=!busy&&!error&&(r.state==='active'||(r.manager==='ufw'&&r.state==='inactive'))
  const rows=portRows(r,zone).filter(row=>{
    if(show==='listen'&&!row.addresses.length||show==='rules'&&!row.actions.size)return false
    return [row.port,row.protocol,...row.addresses,...row.processes].join(' ').toLowerCase().includes(filter.toLowerCase().trim())
  })
  const services=r.zones.find(z=>z.name===zone)?.services||[]
  const inactive=r.state==='inactive'&&r.manager==='ufw'
  return <div className="ports">
    <div className="portBar">
      <span className={'fwState '+r.state}><ShieldCheck size={15}/>{managers[r.manager]} {r.manager!=='none'&&status[r.state]}</span>
      {r.zones.length>0&&<select aria-label="防火墙区域" value={zone} onChange={e=>selectZone(e.target.value)}>
        {r.zones.map(z=><option key={z.name}>{z.name}</option>)}</select>}
      <div className="grow"/>
      <time>{new Date(r.updated).toLocaleTimeString()}</time>
      <IconBtn label="刷新端口" disabled={busy} onClick={()=>void refresh(r.elevated&&!r.root&&!s.privilege.root?'':undefined).catch(()=>!r.elevated&&!s.privilege.sudo&&setEditor({kind:'read'}))}><RefreshCw className={busy?'spin':''}/></IconBtn>
      {!r.root&&!r.elevated&&!(s.privilege.root||s.privilege.sudo)&&<button disabled={busy} className="btn" onClick={()=>setEditor({kind:'read'})}><KeyRound size={14}/>管理员读取</button>}
      {inactive&&<button className="btn" disabled={!canEdit} onClick={()=>setEditor({kind:'enable'})}>启用 UFW</button>}
      <button className="btn primary" disabled={!canEdit} onClick={()=>setEditor({kind:'rule',operation:'allow'})}><Plus size={15}/>新建规则</button>
    </div>
    {error&&<p className="error">{error}</p>}
    {r.socketError&&<p className="error">未能执行 ss 或 netstat，无法读取监听状态。</p>}
    <p className="portHint">{r.state==='restricted'?'请点击“管理员读取”查看完整规则和进程，并解锁编辑。':
      inactive?'UFW 已停用。新增规则将预置，需单独启用 UFW 才会生效。':
      r.manager==='firewalld'&&r.state==='inactive'?'firewalld 未运行，仅显示监听信息。':
      '监听和本机入站规则分开显示。外部能否访问还取决于绑定地址、其他规则与上游网络。'}</p>
    <div className="portFilters">
      <div className="portSearch"><Search size={14}/><input aria-label="筛选端口" value={filter} placeholder="端口、地址或进程" onChange={e=>search(e.target.value)}/></div>
      <select aria-label="端口类型" value={show} onChange={e=>setShow(e.target.value)}>
        <option value="all">全部端口</option><option value="listen">正在监听</option><option value="rules">已设规则</option>
      </select>
      <span>{rows.length} 项</span>
    </div>
    <div className="portGrid portHeader"><span>端口 / 协议</span><span>本地监听地址</span><span>进程 · PID</span><span>入站规则</span><span>快捷操作</span></div>
    {rows.map(row=>{
      const protectedSSH=row.protocol==='tcp'&&r.sshPorts.includes(row.port)
      const address=row.addresses.join('、'),process=row.processes.join('，')
      const label=actionLabel(row,r)
      return <div key={row.port+row.protocol} className="portGrid portEntry">
        <span className="portNumber">{row.port} <small>{row.protocol.toUpperCase()}</small></span>
        <span title={address} className="bind">{address|| (r.socketError?'未读取':'未监听')}</span>
        <span title={process}>{process||(address&&!r.elevated?'权限受限':'—')}</span>
        <span className={label==='放行'?'ok':label==='拒绝'?'danger':''}>{label}</span>
        {protectedSSH?<span className="locked"><LockKeyhole size={12}/>SSH 保护</span>:<div className="portLinks">
          <button disabled={!canEdit||label==='放行'} onClick={()=>setEditor({kind:'rule',port:row.port,protocol:row.protocol,operation:'allow'})}>放行</button>
          <button disabled={!canEdit||label==='拒绝'} onClick={()=>setEditor({kind:'rule',port:row.port,protocol:row.protocol,operation:'deny'})}>关闭</button>
        </div>}
      </div>
    })}
    {!rows.length&&<Empty>没有匹配的端口</Empty>}
    {(services.length>0||r.extra.length>0||r.rules.some(v=>v.scope))&&<details><summary>服务、来源限制及其他规则</summary>
      <pre>{[...services,...r.rules.filter(f=>f.scope).map(f=>f.port+'/'+f.protocol+' '+f.operation+' '+f.scope),...r.extra].join('\n')}</pre>
    </details>}
    {editor&&createPortal(<RuleDialog s={s} editor={editor} r={r} zone={zone} refresh={refresh}
      update={accept} record={record} toast={toast} close={()=>setEditor(undefined)} invalidate={()=>setError('规则可能已变化，请刷新核对。')}/>,document.body)}
  </div>
}

function RuleDialog({s,editor,r,zone,refresh,update,record,toast,close,invalidate}:Props&{
  editor:Editor;r:PortReport;zone:string;refresh:(secret:string)=>Promise<void>;update:(r:PortReport)=>void;close:()=>void;invalidate:()=>void
}){
  const rule=editor.kind==='rule'?editor:undefined
  const [port,setPort]=useState(rule?.port?.toString()||'')
  const [protocol,choose]=useState<Protocol>(rule?.protocol||'tcp')
  const [operation,select]=useState(rule?.operation||'allow')
  const [password,setPassword]=useState(''),[error,setError]=useState('')
  const [preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[agreed,agree]=useState(false)
  const read=editor.kind==='read',enable=editor.kind==='enable'
  const inactive=r.state==='inactive'
  const title=read?'管理员读取':enable?'启用 UFW':rule?.port?(operation==='allow'?'放行端口':'关闭端口'):'新建端口规则'
  const change:Change=enable?{operation:'enable'}:{port:Number(port),protocol,operation,zone}
  const invalid=!enable&&!read&&(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)
  useEffect(()=>{
    setPreview('');setError('')
    if(read||invalid)return
    let active=true
    api!.firewall(s.id,change,false).then(value=>{if(active)setPreview(value)}).catch(e=>{if(active)setError(errorText(e))})
    return ()=>{active=false}
  },[port,protocol,operation])
  async function submit(){
    if(busy||(!read&&!preview)||invalid||(enable&&!agreed))return
    const name=enable?title:(operation==='allow'?'放行 ':'拒绝 ')+port+'/'+protocol
    setBusy(true);setError('')
    try{
      if(read)await refresh(password)
      else{
        const info=await api!.firewall(s.id,change,true,password)
        update(info)
        record({host:s.host.name,name,time:new Date().toLocaleString(),status:'完成'})
      }
      toast(read?'已读取完整端口信息':enable?'UFW 已启用':inactive?'已核对预置规则，UFW 尚未启用':'已核对防火墙规则')
      close()
    }catch(e){
      if(!read){
        record({host:s.host.name,name,time:new Date().toLocaleString(),status:'失败'})
        invalidate()
      }
      setPassword('');setError(errorText(e));setBusy(false)
    }
  }
  return <Modal title={title} icon={<Network/>} close={close} lock={busy}>
    <form onSubmit={e=>{e.preventDefault();void submit()}}>
      <div className="form ruleEditor">
        <div className="target"><ShieldCheck size={16}/><b>{s.host.name}</b><span>{s.host.user}@{s.host.host}</span><em>{managers[r.manager]} {zone}</em></div>
        {rule&&<div className="row">
          <label>端口号<input required autoFocus={!rule.port} disabled={!!rule.port} type="number" min="1" max="65535" value={port} onChange={e=>setPort(e.target.value)} placeholder="1–65535"/></label>
          <label>协议<select value={protocol} disabled={!!rule.port} onChange={e=>choose(e.target.value as Protocol)}><option value="tcp">TCP</option><option value="udp">UDP</option></select></label>
          <label>入站策略<select value={operation} disabled={!!rule.port} onChange={e=>select(e.target.value as 'allow'|'deny')}><option value="allow">放行</option><option value="deny">拒绝</option></select></label>
        </div>}
        {read?<p className="hint">本次使用 sudo 读取监听进程与防火墙规则，不更改配置。</p>:<>
          <div className="notice"><AlertTriangle size={16}/>{enable?
            '启用会影响整台主机。将先为当前 SSH 来源插入放行规则，再启用所有预置规则。其他连接可能中断，请确认有备用控制台。':
            (inactive?'当前只预置规则。':'')+(operation==='allow'?'向所有来源放行此端口，不会启动服务。':'拒绝此端口的入站流量，不会结束监听进程。')+' 更具体的规则、容器转发可能影响实际结果。'}</div>
          {preview&&<pre className="script">{preview}</pre>}
          {enable&&<label className="check"><input type="checkbox" checked={agreed} onChange={e=>agree(e.target.checked)}/>我已核对 SSH 来源和所有预置规则，确认启用</label>}
        </>}
        {!r.root&&<label>sudo 密码<input autoComplete="new-password" type="password" placeholder="仅本次使用，免密 sudo 可留空" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
        {error&&<p className="error">{error}</p>}
      </div>
      <footer><button type="button" className="btn" disabled={busy} onClick={close}>取消</button>
        <button className={'btn '+(enable?'destructive':'primary')} disabled={busy||invalid||(!read&&!preview)||(enable&&!agreed)}>
          <Check size={14}/>{busy?'正在处理…':read?'读取状态':enable?'确认启用':inactive?'保存预置规则':'确认执行'}
        </button>
      </footer>
    </form>
  </Modal>
}
