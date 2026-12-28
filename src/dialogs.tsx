import {useEffect,useRef,useState} from 'react'
import {version} from '../package.json'
import {AlertTriangle,Check,CircleHelp,Copy,Download,Eye,EyeOff,FileKey2,FolderOpen,KeyRound,Play,Plus,Server,Settings2,Sparkles,SquareTerminal,Trash2} from 'lucide-react'
import {applyTheme, asTheme, themeList} from './theme'
import {FitAddon} from '@xterm/addon-fit'
import {api,asPlain,clipWrite,errorText,sameConnection,type Host,type Options,type LogEntry,type AIConfig} from './types'
import type {AssistantTask} from './assistant'
import {bindInput,newTerm,type Session} from './session'
import {mirrors,fullCommand,gpuFreeInstall,type Recipe} from './recipes'
import {Modal,IconBtn,Logo,type Notify} from './common'
import {newHostId,profile,validProfile,type Profile,type SaveAction} from './hostProfile'

type Common={close:()=>void;toast:Notify}
export function DeleteHost({host,connected,remove,close}:{
  host:Host;connected:boolean;remove:()=>Promise<void>;close:()=>void
}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function confirmRemoval(){
    setBusy(true)
    try{await remove()}
    catch(e){setError(errorText(e));setBusy(false)}
  }
  return <Modal title="删除主机" icon={<Trash2 className="danger"/>} close={close} lock={busy}>
    <div className="form">
      <div className="target"><Server size={16}/><b>{host.name}</b><span>{host.user}@{host.host}:{host.port}</span></div>
      <p>{connected?'这会关闭此主机的会话。':''}设备上保存的这条主机记录和登录凭据将被删除。远程服务器上的文件不受影响。</p>
      {error&&<p className="error">{error}</p>}
    </div>
    <footer>
      <button autoFocus className="btn" disabled={busy} onClick={close}>取消</button>
      <button className="btn destructive" disabled={busy} onClick={confirmRemoval}>确认删除</button>
    </footer>
  </Modal>
}

export function HostDialog({initial,draft,groups,save,remove,login=false,authError,connected,close,toast}:Common&{
  initial?:Host;draft?:Profile;groups:string[];login?:boolean;authError?:string;connected:boolean;save:(h:Host,p:string,action:SaveAction)=>void;remove:()=>void
}){
  const [h,setH]=useState<Host>(()=>initial||{host:'',user:'root',port:22,group:groups[0]||'我的主机',auth:'password',name:'',...draft,id:newHostId(),keyFile:'',remember:false})
  const [password,setP]=useState(''), [show,showP]=useState(false), [err,setErr]=useState(authError?'登录失败，请核对用户名和'+(initial?.auth==='key'?'私钥':'密码'):'')
  const [busy,setBusy]=useState(false)
  const set=(fields:Partial<Host>)=>setH({...h,...fields})
  const pass=h.auth==='password'
  const reauth=!!authError
  const stored=initial?.remember && sameConnection(initial,h) && !reauth
  const saveOnly=connected||!api
  const willDisconnect=connected && initial && !sameConnection(initial,h)
  async function submit(action:SaveAction){
    if(busy)return
    const fields=profile(h)
    if(!validProfile(fields)){setErr('请检查主机地址、端口和用户。主机地址无需填写协议或端口。');return}
    if(api&&!pass&&!h.keyFile){setErr('请选择 SSH 私钥');return}
    if(api&&((action==='connect'&&pass)||h.remember||(reauth&&pass))&&!password&&!(stored&&h.remember)){setErr('请输入密码或私钥口令');return}
    try {
      setBusy(true)
      if(!api){
        save({...fields,id:h.id,keyFile:'',remember:false},'',action)
        return
      }
      const host={...h,...fields}
      if(h.remember||initial?.remember)await api.credentials(host,h.remember?password:'',h.remember)
      save(host,action==='connect'?password:'',action)
    }catch(e){setErr(errorText(e));setBusy(false)}
  }
  return <Modal title={login?(reauth?'重新登录':'连接主机'):initial?'编辑主机':draft?'导入主机':'新建连接'} icon={<Server/>} close={close} lock={busy}>
    <form onSubmit={e=>{e.preventDefault();void submit(saveOnly?'save':'connect')}}>
      <div className="form">
        {draft&&<p className="hint">请核对导入的地址、端口和用户名。保存后才会添加到主机列表。</p>}
        {login?<>
          <div className="target">{h.host}:{h.port}</div>
          {reauth&&<p className="notice"><AlertTriangle size={16}/>账号或密码不正确，请重新填写后连接。</p>}
          <label>用户名<input required autoFocus={!pass||undefined} value={h.user} onChange={e=>set({user:e.target.value})}/></label>
          {!pass&&<label>私钥文件<div className="inset"><input readOnly placeholder={api?'请选择本机文件':'请在桌面端选择私钥'} value={h.keyFile}/><IconBtn label="选择私钥" disabled={!api} onClick={async()=>{const file=await api?.key();if(file)set({keyFile:file})}}><FolderOpen/></IconBtn></div></label>}
        </>:<>
          <div className="row">
            <label>主机名称<input autoFocus placeholder="例如 Web Server" value={h.name} onChange={e=>set({name:e.target.value})}/></label>
            <label>所属分组<input list="groups" value={h.group} onChange={e=>set({group:e.target.value})}/><datalist id="groups">{groups.map(g=><option key={g}>{g}</option>)}</datalist></label>
          </div>
          <div className="row port">
            <label>主机地址<input required placeholder="IP 地址或域名" value={h.host} onChange={e=>set({host:e.target.value})}/></label>
            <label>端口<input required type="number" min={1} max={65535} value={h.port||''} onChange={e=>set({port:+e.target.value})}/></label>
          </div>
          <div className="row">
            <label>用户名<input required value={h.user} onChange={e=>set({user:e.target.value})}/></label>
            <label>认证方式<select value={h.auth} onChange={e=>{set({auth:e.target.value as Host['auth'],keyFile:'',remember:false});setP('')}}><option value="password">密码</option><option value="key">SSH 私钥</option></select></label>
          </div>
          {!pass&&<label>私钥文件<div className="inset"><input readOnly placeholder={api?'请选择本机文件':'请在桌面端选择私钥'} value={h.keyFile}/><IconBtn label="选择私钥" disabled={!api} onClick={async()=>{const file=await api?.key();if(file)set({keyFile:file})}}><FolderOpen/></IconBtn></div></label>}
        </>}
        <label>{pass?'密码':'私钥口令'+(reauth?'':'（可选）')}<div className="inset">
          <input autoFocus={login&&pass} autoComplete="new-password" type={show?'text':'password'} value={password} onChange={e=>setP(e.target.value)}
            placeholder={reauth?(pass?'请重新输入登录密码':'请重新输入私钥口令'):stored&&h.remember?'已保存，留空保持原值':pass?'请输入登录密码':'未加密的私钥可留空'}/>
          <IconBtn label="显示或隐藏密码" onClick={()=>showP(!show)}>{show?<EyeOff/>:<Eye/>}</IconBtn>
        </div></label>
        <label className="check"><input type="checkbox" checked={h.remember} onChange={e=>set({remember:e.target.checked})} disabled={!api}/>在本机加密保存{pass?'密码':'口令'}</label>
        {initial&&!login&&api&&<button type="button" className="link" onClick={async()=>{if(await api?.forget(initial))toast('已移除该服务器的指纹记录');else toast('未移除指纹记录')}}><KeyRound size={14}/>移除主机指纹记录</button>}
        {!api&&<p className="hint">主机资料保存在本浏览器中。导出后，在桌面端选择「文件 → 导入主机」，再填写密码或选择私钥即可连接。</p>}
        {willDisconnect&&<p className="notice"><AlertTriangle size={16}/>连接信息已更改，保存时将断开当前 SSH 会话。</p>}
        {err&&<p className="error">{err}</p>}
      </div>
      <footer>
        {initial&&!login&&<button type="button" className="link danger" onClick={remove}><Trash2 size={15}/>删除</button>}
        <span className="grow"/>
        <button type="button" className="btn" disabled={busy} onClick={close}>取消</button>
        {!api&&<button type="button" className="btn" disabled={busy} onClick={()=>submit('export')}><Download size={15}/>保存并导出</button>}
        {!login&&!saveOnly&&<button type="button" className="btn" disabled={busy} onClick={()=>submit('save')}>仅保存</button>}
        <button type="submit" disabled={busy} className="btn primary">{saveOnly?<Check size={15}/>:<Play size={14}/>}
          {saveOnly?(willDisconnect?'断开并保存':initial?'保存修改':'仅保存'):login?'连接':'保存并连接'}
        </button>
      </footer>
    </form>
  </Modal>
}

export function Preferences({options,config,save,ai,toast,close}:Common&{options:Options;config:AIConfig;save:(o:Options,c:AIConfig)=>void;ai:boolean}){
  const [o,set]=useState(options), [tab,change]=useState(ai)
  const [base,setBase]=useState(config.base||''),[model,setModel]=useState(config.model||''),[key,setKey]=useState(''),[err,setErr]=useState('')
  const [retain,setRetain]=useState(!!config.saved)
  async function submit(){
    try{
      const conf=await api?.saveAI(base.trim(),model.trim(),key.trim(),retain) || {}
      save(o,conf);toast('设置已保存')
    }catch(e){change(true);setErr(errorText(e))}
  }
  function revert(){applyTheme(asTheme(options.theme));close()}
  return <Modal title="设置" icon={<Settings2/>} close={revert}>
    <div className="form">
      <div className="segmented">
        <button className={!tab?'chosen':''} onClick={()=>change(false)}><SquareTerminal/>终端</button>
        <button className={tab?'chosen':''} onClick={()=>change(true)}><Sparkles/>AI 助手</button>
      </div>
      {tab?<><label>接口地址<input disabled={!api} placeholder="https://example.com/v1" value={base} onChange={e=>{setBase(e.target.value);setRetain(false)}}/></label>
        <label>模型名称<input disabled={!api} placeholder="填写服务商提供的模型 ID" value={model} onChange={e=>setModel(e.target.value)}/></label>
        <label>API Key<div className="inset"><input disabled={!api} type="password" autoComplete="new-password" placeholder={retain?'已加密保存，留空保持原值':'本机模型可留空'} value={key} onChange={e=>setKey(e.target.value)}/><FileKey2 size={16}/></div></label>
        <p className="hint">{api?'支持 Chat Completions 接口，仅限 HTTPS 或本机 HTTP。密钥在本机加密保存。每次请求携带最近 14 条消息。AI 任务执行后会自动向模型发送命令和输出，请避免处理敏感数据。':'浏览器环境使用本地规则，桌面客户端可配置 AI 模型。'}</p>
        {config.base&&<button className="link danger" onClick={()=>{setKey('');setBase('');setModel('');setRetain(false)}}>清除模型和密钥，恢复本地规则</button>}
      </>:<>
        <label>界面主题
          <div className="themeGrid">
            {themeList.map(t=><button type="button" key={t.id} className={asTheme(o.theme)===t.id?'chosen':''}
              onClick={()=>{set({...o,theme:t.id});applyTheme(t.id)}}>
              <span className="swatch">{t.swatch.map(c=><i key={c} style={{background:c}}/>)}</span>
              {t.label}
            </button>)}
          </div>
        </label>
        <label>终端字号 · {o.fontSize} px<input type="range" min="11" max="21" value={o.fontSize} onChange={e=>set({...o,fontSize:+e.target.value})}/></label>
        <label>回滚缓冲区<select value={o.scrollback} onChange={e=>set({...o,scrollback:+e.target.value})}>{[1000,5000,10000,20000].map(n=><option key={n} value={n}>{n} 行</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={o.blink} onChange={e=>set({...o,blink:e.target.checked})}/>光标闪烁</label>
      </>}
      {err&&<p className="error">{err}</p>}
    </div>
    <footer><button className="btn" onClick={revert}>取消</button><button className="btn primary" onClick={submit}>保存设置</button></footer>
  </Modal>
}

export function TaskDialog({session:s,recipe,ai,record,close,toast}:Common&{session:Session;recipe:Recipe;ai?:AssistantTask;record:(entry:LogEntry)=>void}){
  const [mirror,select]=useState<string>(ai?.mirror||Object.keys(mirrors)[0])
  const [phase,phaseTo]=useState<'check'|'active'|'done'|'failed'>(
    ai?.mode==='read'||(ai?.mode==='full'&&s.aiFullAccess)?'active':'check')
  const [script,edit]=useState(recipe.code)
  const pre=phase==='check', running=phase==='active'
  const holder=useRef<HTMLDivElement>(null)
  const terminal=useRef<ReturnType<typeof newTerm>|null>(null)
  const text=recipe.id==='mirror'?script.replace('@mirror@',mirror):script
  function dismiss(){
    if(pre)ai?.onResult?.({status:'已取消'})
    close()
  }
  useEffect(()=>{
    if(pre || !holder.current)return
    let output='',finished=false
    const t=newTerm({blink:true,fontSize:13,scrollback:5000,theme:asTheme(document.documentElement.dataset.theme)})
    terminal.current=t
    const fit=new FitAddon()
    t.loadAddon(fit)
    t.open(holder.current)
    fit.fit()
    t.focus()
    bindInput(t,s.id,()=>!!s.job,true)
    t.onResize(({cols,rows})=>api?.resize(s.id,cols,rows,true))
    const ro=new ResizeObserver(()=>fit.fit())
    ro.observe(holder.current)
    const finish=(success:boolean)=>{
      if(finished)return
      finished=true
      t.writeln('\r\n'+(success?'\x1b[92m✓ 已完成':'\x1b[91m任务失败或已中断')+'\x1b[0m')
      s.job=undefined
      const status=success?'完成':'失败'
      ai?.onResult?.({status,output:asPlain(output).trim(),edited:script!==recipe.code?script:undefined,
        mirror:recipe.id==='mirror'?mirror:undefined})
      record({host:s.host.name,name:recipe.title,time:new Date().toLocaleString(),status,
        recipe:recipe.id,ai:!!ai,mirror:recipe.id==='mirror'?mirror:undefined,code:recipe.privileged===false?script:undefined})
      // AI 助手已把结果写回对话，结束后直接关掉任务窗，避免再弹一层输出页。
      if(ai){close();return}
      phaseTo(success?'done':'failed')
    }
    s.job=(type,data)=>{
      if(type==='output'){
        t.write(data)
        if(ai)output=(output+data).slice(-32000)
      }
      if(type==='exit'){
        if(data.code!=null){
          t.writeln('\r\n退出码 '+data.code)
          if(ai)output=(output+'\n退出码 '+data.code).slice(-32000)
        }
        // 等最后一帧 PTY 输出落盘后再回调/关窗，避免空输出中断 agent 续跑
        setTimeout(()=>finish(data.code===0),30)
      }
    }
    api!.run(s.id,fullCommand({...recipe,code:script},mirror),t.cols,t.rows).catch(e=>{
      if(!finished){output=errorText(e);t.writeln(output);finish(false)}
    })
    return ()=>{s.job=undefined;ro.disconnect();t.dispose()}
  },[pre])
  const title=ai&&pre?'敏感操作确认 · '+recipe.title:recipe.title
  return <Modal title={title} close={dismiss} wide lock={running} icon={<Logo name={recipe.id} size={21}/>}>
    <div className="form task">
      <div className="target"><Server size={16}/><b>{s.host.name}</b><span>{s.host.user}@{s.host.host}:{s.host.port}</span></div>
      {pre?<>{recipe.id==='mirror'&&<label>目标镜像<select value={mirror} onChange={e=>select(e.target.value)}>{Object.entries(mirrors).map(([k,v])=><option key={k} value={k}>{v} {k==='default'?'':k}</option>)}</select></label>}
        <div className="notice"><AlertTriangle size={16}/><span>{ai&&<b>AI 请求执行敏感操作。 </b>}{recipe.detail}</span></div>
        {(recipe.id==='gpu-reboot'||recipe.id==='gpu-poweroff')&&<div className="installHint">
          <div className="between"><span>若尚未安装 gpu-free，先复制到终端执行</span>
            <IconBtn label="复制安装命令" onClick={()=>void clipWrite(gpuFreeInstall).then(ok=>toast(ok?'安装命令已复制':'无法写入剪贴板'))}><Copy/></IconBtn></div>
          <pre className="script installCmd">{gpuFreeInstall}</pre>
        </div>}
        <div className="between">命令预览 · {recipe.privileged===false?'当前登录用户':s.privilege.root?'当前已是 root':s.privilege.sudo?'免密 sudo 自动提权':'root / sudo · Bash'}<IconBtn label="复制脚本" onClick={()=>void clipWrite(text).then(ok=>toast(ok?'脚本已复制':'无法写入剪贴板'))}><Copy/></IconBtn></div>
        {recipe.privileged===false?<textarea className="script" value={script} onChange={e=>edit(e.target.value)}/>:<pre className="script">{text}</pre>}
        <p className="hint">请确认目标主机和命令。运行时可以在任务终端输入密码或响应提示。</p></>:<>
          {ai&&<details className="aiScript"><summary>{ai.mode==='full'?'完全授权':ai.mode==='read'?'只读检查':'已确认'} · 查看执行脚本</summary><pre className="script">{text}</pre></details>}
          <div className="job"><div className="taskTty" ref={holder}/></div>
        </>}
    </div>
    <footer>{pre?<><button className="btn" autoFocus={!!ai} onClick={dismiss}>取消</button>
      <button className="btn primary" disabled={!script.trim()||s.state!=='ready'} onClick={()=>phaseTo('active')}><Play size={15}/>确认执行</button></>:
      running?<><span className="muted">正在执行，请留意终端提示</span><span className="grow"/>
        <button className="btn" onClick={()=>terminal.current?.focus()}>输入</button>
        <button className="btn danger" onClick={()=>{api?.input(s.id,'\x03',true);toast('已发送 Ctrl+C')}}>中断任务</button>
        <button className="btn danger" onClick={()=>{if(confirm('强制断开当前 SSH 连接？远程程序可能仍在运行。')){void api?.disconnect(s.id);s.receive('closed','用户已断开连接')}}}>断开连接</button></>:
      <button className="btn primary" onClick={close}><Check size={16}/>关闭</button>}
    </footer>
  </Modal>
}
export function Help({close}:{close:()=>void}){
  return <Modal title="使用帮助" icon={<CircleHelp/>} close={close}>
    <div className="form help">
      <h2>Lantern SSH <small>v{version}</small></h2>
      <p>{api?'点主机列表右上角的加号，新建 SSH 连接。首次连接请核对主机指纹。双击已保存主机即可连接，已打开的会话会直接跳转。':'在浏览器中可以保存、编辑和导出主机资料。要建立 SSH 连接，请在 Lantern SSH 桌面端选择「文件 → 导入主机」。'}</p>
      <p>点击主机右侧的“…”或右键主机，可连接、编辑、复制地址或删除。拖动左右和底部分隔线可调整面板尺寸，双击可恢复默认尺寸。</p>
      <p>系统监控会从当前主机采集数据。端口管理分别显示监听情况与防火墙规则。请在修改规则前确认目标主机和影响范围。</p>
      <p>常用命令会直接发到当前终端。快捷操作中的安装任务仍会先预览再执行。底部「执行记录」可再次运行历史命令。文件管理支持拖拽上传、传输进度，以及双击文本文件进行编辑保存。上传和下载不会覆盖已有文件。</p>
      <p>AI 助手可执行常用只读检查。安装、下载、修改、删除和未知操作默认需要确认。勾选「完全授权」后，当前连接中的 AI 任务可直接执行，断开后失效。接入模型后，助手会自动回传任务命令和输出，请避免处理敏感数据。</p>
      <p>终端下方的命令栏可发送整行命令，↑ / ↓ 切换本机保存的历史命令。终端内仍可直接输入，远程 shell 自己的历史同样可用。底部「使用技巧」按分类列出终端、Vim、全选删除和文件管理快捷键。</p>
      {[['新建连接','Ctrl + Shift + T'],['搜索主机','Ctrl + Shift + K'],['查找终端内容','Ctrl + Shift + F'],['复制 / 粘贴','Ctrl + Shift + C / V'],['关闭会话','Ctrl + Shift + W']].map(([name,key])=><div className="between" key={name}>{name}<kbd>{key}</kbd></div>)}
    </div>
  </Modal>
}
