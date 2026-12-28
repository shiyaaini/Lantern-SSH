import {useEffect,useState} from 'react'
import {KeyRound,RefreshCw,Search,Skull,XCircle} from 'lucide-react'
import {api,errorText,type LogEntry,type Proc,type ProcessReport} from './types'
import {Empty,IconBtn,Modal,type Notify} from './common'
import type {Session} from './session'

type Props={s:Session;toast:Notify;record:(entry:LogEntry)=>void}
type KillAsk={proc:Proc;signal:'TERM'|'KILL';needSecret?:boolean}

export function Processes({s,toast,record}:Props){
  const [report,setReport]=useState<ProcessReport>()
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [filter,search]=useState(''),[sort,setSort]=useState<'cpu'|'mem'|'pid'>('cpu')
  const [ask,setAsk]=useState<KillAsk>(),[secret,setSecret]=useState('')
  const [elevate,setElevate]=useState(false)
  async function refresh(password?:string){
    setBusy(true);setError('')
    try{
      let next=await api!.inspect(s.id,'processes',password)
      if(!next.root&&password===undefined&&(s.privilege.sudo||s.privilege.root)){
        try{next=await api!.inspect(s.id,'processes',s.privilege.root?undefined:'')}catch{/* 保持普通列表 */}
      }
      setReport(next)
      return next
    }catch(e){
      setError(errorText(e))
      throw e
    }finally{setBusy(false)}
  }
  async function confirmKill(){
    if(!ask)return
    setBusy(true);setError('')
    try{
      const elev=ask.needSecret?secret:s.elevation(true)
      const next=await api!.killProcess(s.id,ask.proc.pid,ask.signal,elev===null?undefined:elev)
      setReport(next)
      setAsk(undefined);setSecret('')
      toast(`已向 PID ${ask.proc.pid} 发送 ${ask.signal==='KILL'?'强制结束':'结束'} 信号`)
      record({host:s.host.name,name:`结束进程 ${ask.proc.name||ask.proc.pid}`,time:new Date().toLocaleString(),
        status:'完成',code:`kill -s ${ask.signal} ${ask.proc.pid}`})
    }catch(e){
      const msg=errorText(e)
      if(!ask.needSecret&&/sudo|权限|password|Operation not permitted|Not permitted/i.test(msg)){
        if(s.privilege.sudo){
          try{
            const next=await api!.killProcess(s.id,ask.proc.pid,ask.signal,'')
            setReport(next);setAsk(undefined);setSecret('')
            toast(`已向 PID ${ask.proc.pid} 发送结束信号`)
            return
          }catch{/* fall through to password */}
        }
        setAsk({...ask,needSecret:true})
        setError('当前用户权限不足，可输入 sudo 口令后重试')
      }else{
        setError(msg)
        toast(msg)
      }
    }finally{setBusy(false)}
  }
  useEffect(()=>{void refresh().catch(()=>{})},[s])
  const q=filter.trim().toLowerCase()
  const rows=(report?.items||[]).filter(p=>{
    if(!q)return true
    return [p.pid,p.user,p.name,p.args,p.stat].join(' ').toLowerCase().includes(q)
  }).sort((a,b)=>sort==='pid'?a.pid-b.pid:b[sort]-a[sort]||a.pid-b.pid)
  return <div className="processes">
    <div className="procBar">
      <span>{report?`${rows.length} / ${report.items.length} 个进程`:'读取进程…'}{report?.user?` · ${report.user}`:''}{report?.root?' · root':''}</span>
      <div className="grow"/>
      {report&&<time>{new Date(report.updated).toLocaleTimeString()}</time>}
      <IconBtn label="刷新进程" disabled={busy} onClick={()=>void refresh().catch(()=>{})}><RefreshCw className={busy?'spin':''}/></IconBtn>
      {!(s.privilege.root||s.privilege.sudo)&&<button className="btn" disabled={busy} onClick={()=>setElevate(true)}><KeyRound size={14}/>管理员刷新</button>}
      {(s.privilege.root||s.privilege.sudo)&&<button className="btn" disabled={busy} onClick={()=>void refresh(s.privilege.root?undefined:'').catch(()=>{})}><KeyRound size={14}/>管理员刷新</button>}
    </div>
    {error&&!ask&&<p className="error">{error}</p>}
    <p className="procHint">默认按 CPU 占用排序。结束进程会向目标发送信号；普通结束无效时可强制结束。结束关键系统或当前 SSH 相关进程可能导致断连。</p>
    <div className="procFilters">
      <div className="portSearch"><Search size={14}/><input aria-label="筛选进程" value={filter} placeholder="PID、用户、命令" onChange={e=>search(e.target.value)}/></div>
      <select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
        <option value="cpu">按 CPU</option><option value="mem">按内存</option><option value="pid">按 PID</option>
      </select>
    </div>
    {!report?<Empty>{error||'正在读取进程列表…'}{error&&<button className="link" onClick={()=>void refresh().catch(()=>{})}>重试</button>}</Empty>:<>
      <div className="procGrid procHeader"><span>PID</span><span>用户</span><span>CPU</span><span>内存</span><span>运行时间</span><span>命令</span><span>操作</span></div>
      {rows.map(p=><div key={p.pid} className="procGrid procEntry">
        <span className="procPid">{p.pid}</span>
        <span title={p.user}>{p.user||'—'}</span>
        <span>{p.cpu.toFixed(1)}%</span>
        <span>{p.mem.toFixed(1)}%</span>
        <span title={p.etime}>{p.etime||'—'}</span>
        <span className="procCmd" title={p.args||p.name}>{p.args||p.name||'—'}</span>
        <div className="portLinks">
          <button disabled={busy||p.pid<2} title="结束进程" onClick={()=>{setError('');setAsk({proc:p,signal:'TERM'})}}><XCircle size={13}/>结束</button>
          <button disabled={busy||p.pid<2} title="强制结束" onClick={()=>{setError('');setAsk({proc:p,signal:'KILL'})}}><Skull size={13}/>强制</button>
        </div>
      </div>)}
      {!rows.length&&<Empty>没有匹配的进程</Empty>}
    </>}
    {elevate&&<Modal title="管理员读取进程" close={()=>{if(!busy){setElevate(false);setSecret('')}}} lock={busy}>
      <form className="form" onSubmit={e=>{e.preventDefault();void refresh(secret).then(()=>{setElevate(false);setSecret('')},()=>{})}}>
        <p className="hint">使用 sudo 读取完整进程信息。免密 sudo 可留空。</p>
        <label>sudo 口令<input type="password" autoComplete="new-password" autoFocus value={secret} onChange={e=>setSecret(e.target.value)}/></label>
        {error&&<p className="error">{error}</p>}
        <footer><button type="button" className="btn" disabled={busy} onClick={()=>{setElevate(false);setSecret('')}}>取消</button>
          <button className="btn primary" disabled={busy}>{busy?'读取中…':'确认'}</button></footer>
      </form>
    </Modal>}
    {ask&&<Modal title={ask.signal==='KILL'?'强制结束进程':'结束进程'} close={()=>{if(!busy){setAsk(undefined);setSecret('');setError('')}}} lock={busy}>
      <div className="form">
        <p className="notice">将向 <b>PID {ask.proc.pid}</b>（{ask.proc.name||'未知'}）发送 {ask.signal==='KILL'?'SIGKILL 强制结束':'SIGTERM 结束'} 信号。</p>
        <p className="hint">{ask.proc.args||ask.proc.name}</p>
        {ask.needSecret&&<label>sudo 口令<input type="password" autoComplete="new-password" autoFocus value={secret} onChange={e=>setSecret(e.target.value)} placeholder="结束其他用户进程时可能需要"/></label>}
        {error&&<p className="error">{error}</p>}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={()=>{setAsk(undefined);setSecret('');setError('')}}>取消</button>
          <button className={'btn primary'+(ask.signal==='KILL'?' dangerBtn':'')} disabled={busy} onClick={()=>void confirmKill()}>{busy?'执行中…':ask.signal==='KILL'?'强制结束':'确认结束'}</button>
        </footer>
      </div>
    </Modal>}
  </div>
}
