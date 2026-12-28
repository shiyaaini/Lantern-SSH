import {useEffect,useLayoutEffect,useMemo,useRef,useState,type MouseEvent} from 'react'
import {ArrowRightLeft,ArrowUp,AppWindow,Copy,Download,File,Folder,FolderOpen,FolderPlus,PencilLine,RefreshCw,Save,Server,Trash2,Upload} from 'lucide-react'
import {Empty,IconBtn,Modal,type Notify} from './common'
import {api,bytes,clipWrite,errorText,type EditorDraft,type FileEntry,type FileList,type FileProgress} from './types'
import type {Session} from './session'
import {applyTheme,asTheme} from './theme'

const textName=/^(Dockerfile|Makefile|LICENSE|README|Jenkinsfile|Gemfile|Procfile)$/i
const textExt=/\.(txt|md|markdown|json|xml|html?|css|scss|less|jsx?|tsx?|mjs|cjs|py|rb|go|rs|java|c|cc|cpp|h|hpp|cs|php|sh|bash|zsh|ps1|bat|ya?ml|toml|ini|conf|cfg|log|csv|sql|vue|svelte|kt|swift|lua|r|env|gitignore|dockerignore|editorconfig|properties|svg)$/i
export const isDocument=(name:string)=>textExt.test(name)||textName.test(name)

type Transfer=FileProgress&{index?:number;count?:number}
type Editor={path:string;name:string;content:string;dirty:boolean}
type Menu={entry?:FileEntry; x:number; y:number}
type CopyTarget={files:FileEntry[]}

export function Files({s,peers=[],toast}:{s:Session;peers?:Session[];toast:Notify}){
  const box=useRef<HTMLDivElement>(null)
  const [list,setList]=useState<FileList>({dir:'',items:[]})
  const [path,setPath]=useState(''), [loading,setLoading]=useState(false)
  const [error,setError]=useState(''),[adding,setAdding]=useState(false),[name,setName]=useState('')
  const [hover,setHover]=useState(false),[busy,setBusy]=useState(false)
  const [transfer,setTransfer]=useState<Transfer|null>(null)
  const [editor,setEditor]=useState<Editor|null>(null)
  const [picked,setPicked]=useState<string[]>([])
  const [anchor,setAnchor]=useState('')
  const [menu,setMenu]=useState<Menu|null>(null)
  const [renaming,setRenaming]=useState('')
  const [draft,setDraft]=useState('')
  const [copying,setCopying]=useState<CopyTarget|null>(null)
  const [copyTo,setCopyTo]=useState('')
  const [copyDir,setCopyDir]=useState('')
  const renameLock=useRef(false)
  const rows=useMemo(()=>list.items.slice().sort((a,b)=>Number(b.folder)-Number(a.folder)||a.name.localeCompare(b.name)),[list.items])
  const join=(file:string)=>(list.dir==='/'?'':list.dir)+'/'+file
  const chosen=rows.filter(f=>picked.includes(f.name))
  const current=chosen[0]
  const canCopy=peers.length>0&&!!api?.copyFiles
  async function refresh(dir=list.dir){
    const data=await api!.files(s.id,'list',dir) as FileList
    setList(data);setPath(data.dir);s.fileDir=data.dir
    setPicked(prev=>prev.filter(n=>data.items.some(f=>f.name===n)))
  }
  async function request(action:'mkdir'|'list'|'upload'|'download',remote:string){
    if(busy)return
    setError('');setMenu(null)
    if(action==='list'||action==='mkdir')setLoading(true)
    try{
      if(action==='upload')setTransfer({action,name:'选择文件…',done:0,total:0})
      if(action==='download')setTransfer({action,name:remote.split('/').pop()||'',done:0,total:0})
      if(action!=='list'){
        const ok=await api!.files(s.id,action,remote)
        if(!ok){setTransfer(null);if(action!=='mkdir')return}
        else toast(({mkdir:'已创建文件夹',download:'下载完成',upload:'上传完成'})[action])
        setAdding(false);setName('')
      }
      await refresh(action==='list'?remote:list.dir)
    }catch(e){setError(errorText(e))}
    finally{setLoading(false);setTransfer(null)}
  }
  function activate(f:FileEntry){
    if(f.link||busy)return
    if(f.folder)void request('list',join(f.name))
    else if(isDocument(f.name))void openDoc(f.name,f.size)
    else void request('download',join(f.name))
  }
  async function openDoc(file:string,size:number){
    if(size>1024*1024){toast('文件超过 1 MB，请下载后编辑');return}
    setLoading(true);setError('');setMenu(null)
    try{
      const data=await api!.files(s.id,'read',join(file)) as {content:string}
      setEditor({path:join(file),name:file,content:data.content,dirty:false})
    }catch(e){setError(errorText(e))}
    finally{setLoading(false)}
  }
  async function saveDoc(){
    if(!editor||busy)return
    setBusy(true);setError('')
    try{
      await api!.files(s.id,'write',editor.path,{content:editor.content})
      setEditor({...editor,dirty:false})
      toast('已保存 '+editor.name)
      await refresh()
    }catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }
  async function popOut(){
    if(!editor||!api?.openEditor)return
    try{
      await api.openEditor({
        sessionId:s.id, path:editor.path, name:editor.name, content:editor.content,
        theme:asTheme(document.documentElement.dataset.theme)
      })
      setEditor(null)
    }catch(e){toast(errorText(e))}
  }
  useEffect(()=>api?.onEditorSaved?.(info=>{
    if(info.sessionId===s.id)void refresh().catch(()=>{})
  }),[s,list.dir])
  async function ingest(files:File[]){
    if(!files.length||!list.dir||busy)return
    setBusy(true);setError('');setMenu(null)
    try{
      for(let i=0;i<files.length;i++){
        const file=files[i]
        const local=(file as File&{path?:string}).path
        setTransfer({action:'upload',name:file.name,done:0,total:file.size,index:i,count:files.length})
        if(local)await api!.files(s.id,'upload',list.dir,{local})
        else{
          if(file.size>20*1024*1024)throw new Error(file.name+' 过大，请使用上传按钮')
          await api!.files(s.id,'upload',list.dir,{name:file.name,data:new Uint8Array(await file.arrayBuffer())})
        }
      }
      toast(files.length>1?'已上传 '+files.length+' 个文件':'上传完成')
      await refresh()
    }catch(e){setError(errorText(e))}
    finally{setBusy(false);setTransfer(null)}
  }
  async function removeMany(items:FileEntry[]){
    if(!items.length)return
    const label=items.length===1?'「'+items[0].name+'」':items.length+' 个项目'
    if(!confirm('删除 '+label+'？'+(items.some(f=>f.folder)?'文件夹必须为空。':'')))return
    setBusy(true);setError('');setMenu(null)
    try{
      for(const f of items)await api!.files(s.id,'remove',join(f.name))
      toast('已删除 '+label)
      await refresh()
    }catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }
  async function downloadMany(items:FileEntry[]){
    const files=items.filter(f=>!f.folder&&!f.link)
    if(!files.length){toast('请选择要下载的文件');return}
    setBusy(true);setError('');setMenu(null)
    try{
      for(let i=0;i<files.length;i++){
        const f=files[i]
        setTransfer({action:'download',name:f.name,done:0,total:f.size,index:i,count:files.length})
        const ok=await api!.files(s.id,'download',join(f.name))
        if(!ok){setTransfer(null);return}
      }
      toast(files.length>1?'已下载 '+files.length+' 个文件':'下载完成')
    }catch(e){setError(errorText(e))}
    finally{setBusy(false);setTransfer(null)}
  }
  async function applyRename(f:FileEntry){
    if(renameLock.current)return
    renameLock.current=true
    const next=draft.trim()
    setRenaming('')
    if(!next||next===f.name){renameLock.current=false;return}
    if(/[\\/\x00]/.test(next)||next==='.'||next==='..'){toast('名称无效');return}
    setBusy(true);setError('')
    try{
      await api!.files(s.id,'rename',join(f.name),{to:join(next)})
      setPicked([next]);setAnchor(next)
      toast('已重命名')
      await refresh()
    }catch(e){setError(errorText(e))}
    finally{setBusy(false);renameLock.current=false}
  }
  function startRename(f:FileEntry){
    renameLock.current=false
    setMenu(null);setPicked([f.name]);setAnchor(f.name);setRenaming(f.name);setDraft(f.name)
  }
  function pick(f:FileEntry,e:MouseEvent){
    const names=rows.map(r=>r.name)
    if(e.shiftKey&&anchor){
      const i=names.indexOf(anchor), j=names.indexOf(f.name)
      if(i>=0&&j>=0){const [a,b]=i<j?[i,j]:[j,i];setPicked(names.slice(a,b+1));return}
    }
    if(e.ctrlKey||e.metaKey){
      setPicked(prev=>prev.includes(f.name)?prev.filter(n=>n!==f.name):[...prev,f.name])
      setAnchor(f.name)
      return
    }
    setPicked([f.name]);setAnchor(f.name)
  }
  function copyPaths(items:FileEntry[]){
    const text=items.length?items.map(f=>join(f.name)).join('\n'):list.dir
    void clipWrite(text).then(ok=>toast(ok?'已复制路径':'无法写入剪贴板'))
  }
  function startCopy(items:FileEntry[]){
    const files=items.filter(f=>!f.folder&&!f.link)
    if(!files.length){toast('请选择要复制的文件（暂不支持目录）');return}
    if(!peers.length){toast('请先连接另一台服务器');return}
    const peer=peers.find(p=>p.id===copyTo)||peers[0]
    setCopyTo(peer.id)
    setCopyDir(peer.fileDir||'.')
    setCopying({files})
  }
  async function runCopy(){
    if(!copying||!copyTo||busy||!api?.copyFiles)return
    const peer=peers.find(p=>p.id===copyTo)
    if(!peer){toast('目标服务器已断开');setCopying(null);return}
    const dest=(copyDir.trim()||peer.fileDir||'.').trim()
    if(!dest){toast('请填写目标目录');return}
    setBusy(true);setError('');setCopying(null)
    try{
      const paths=copying.files.map(f=>join(f.name))
      setTransfer({action:'copy',name:copying.files[0].name,done:0,total:copying.files[0].size,index:0,count:paths.length})
      const result=await api.copyFiles(s.id,peer.id,paths,dest)
      toast(paths.length>1?`已复制 ${paths.length} 个文件到 ${peer.host.name}`:`已复制到 ${peer.host.name}`)
      peer.fileDir=result.dir
    }catch(e){setError(errorText(e));toast(errorText(e))}
    finally{setBusy(false);setTransfer(null)}
  }
  useEffect(()=>{void request('list',s.fileDir||'')},[])
  useEffect(()=>{
    if(!copying)return
    if(!peers.some(p=>p.id===copyTo)){
      if(!peers.length){setCopying(null);return}
      setCopyTo(peers[0].id)
      setCopyDir(peers[0].fileDir||'.')
    }
  },[peers,copying,copyTo])
  useEffect(()=>api?.listen((id,type,data)=>{
    if(id===s.id&&type==='file')setTransfer(prev=>prev?{...prev,...data}:data)
  }),[s.id])
  const parent=list.dir.split('/').slice(0,-1).join('/')||'/'
  const pct=transfer&&transfer.total>0?Math.min(100,Math.round(transfer.done/transfer.total*100)):0
  return <div className={'files'+(hover?' dropTarget':'')} tabIndex={0} ref={box}
    onMouseDown={e=>{if(!(e.target as HTMLElement).closest('input,textarea'))box.current?.focus()}}
    onClick={e=>{if(!(e.target as HTMLElement).closest('.filerow,.fileMenu,.filebar')){setPicked([]);setMenu(null)}}}
    onContextMenu={e=>{
      if((e.target as HTMLElement).closest('.filerow,.fileMenu,.filebar,.modal'))return
      e.preventDefault()
      setPicked([]);setMenu({x:e.clientX,y:e.clientY})
    }}
    onKeyDown={e=>{
      if(renaming||(e.target as HTMLElement).closest('input,textarea'))return
      if((e.ctrlKey||e.metaKey)&&e.code==='KeyA'){
        e.preventDefault();e.stopPropagation()
        setPicked(rows.map(r=>r.name))
        return
      }
      if(!current){if(e.key==='Escape')setMenu(null);return}
      if(e.key==='Enter'&&chosen.length===1){e.preventDefault();activate(current)}
      else if(e.key==='F2'&&chosen.length===1){e.preventDefault();startRename(current)}
      else if(e.key==='Delete'){e.preventDefault();void removeMany(chosen)}
      else if(e.key==='Escape'){setPicked([]);setMenu(null)}
    }}
    onDragEnter={e=>{e.preventDefault();if(list.dir)setHover(true)}}
    onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setHover(false)}}
    onDrop={e=>{
      e.preventDefault();setHover(false)
      const dropped=Array.from(e.dataTransfer.files)
      if(!dropped.length)return
      if([...e.dataTransfer.items].some(item=>item.webkitGetAsEntry?.()?.isDirectory)){toast('请拖入文件，暂不支持文件夹');return}
      void ingest(dropped)
    }}>
    <div className="filebar">
      <IconBtn label="上一级" disabled={loading||busy||list.dir==='/'} onClick={()=>request('list',parent)}><ArrowUp/></IconBtn>
      <input aria-label="远程目录" value={path} onChange={e=>setPath(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void request('list',path)}}/>
      <IconBtn label="刷新" onClick={()=>request('list',list.dir)} disabled={loading||busy}><RefreshCw/></IconBtn>
      <IconBtn label="新建文件夹" onClick={()=>setAdding(!adding)} disabled={loading||busy||!list.dir}><FolderPlus/></IconBtn>
      <button className="btn" onClick={()=>request('upload',list.dir)} disabled={loading||busy||!list.dir}><Upload size={14}/>上传</button>
    </div>
    {adding&&<form className="filebar" onSubmit={e=>{e.preventDefault();void request('mkdir',join(name))}}>
      <input autoFocus placeholder="新文件夹名称" required value={name} onChange={e=>setName(e.target.value)}/>
      <button className="btn primary" disabled={loading||busy||!name.trim()||name.includes('/')||['.','..'].includes(name)}>创建</button>
    </form>}
    {error&&<p className="error">{error}</p>}
    {hover&&<div className="dropHint"><Upload size={22}/>放到此处即可上传到当前目录</div>}
    {loading?<Empty>正在处理 SFTP 请求…</Empty>:<>
      {rows.map(f=>
      <div className={'filerow'+(picked.includes(f.name)?' chosen':'')} key={f.name}
        onClick={e=>{pick(f,e);setMenu(null)}}
        onDoubleClick={()=>activate(f)}
        onContextMenu={e=>{
          e.preventDefault();e.stopPropagation()
          if(!picked.includes(f.name)){setPicked([f.name]);setAnchor(f.name)}
          setMenu({entry:f,x:e.clientX,y:e.clientY})
        }}>
        {renaming===f.name?<form className="rename" onSubmit={e=>{e.preventDefault();void applyRename(f)}}>
          {f.folder?<Folder className="accent"/>:<File/>}
          <input autoFocus value={draft} onChange={e=>setDraft(e.target.value)}
            onBlur={()=>void applyRename(f)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setRenaming('')}}}/>
        </form>:<button disabled={f.link||busy} title={f.name}>
          {f.folder?<Folder className="accent"/>:<File/>}<span>{f.name}</span></button>}
        <span>{f.folder?'目录':bytes(f.size)}</span><time>{new Date(f.time*1000).toLocaleString()}</time>
        {!f.folder&&!f.link&&<IconBtn label="下载" disabled={busy} onClick={e=>{e.stopPropagation();void request('download',join(f.name))}}><Download/></IconBtn>}
      </div>)}
      {!list.items.length&&!error&&<Empty>空目录，可将文件拖到此处上传</Empty>}
    </>}
    {menu&&<FileMenu target={menu} close={()=>setMenu(null)} picked={chosen}
      canCopy={canCopy}
      open={()=>menu.entry&&activate(menu.entry)}
      download={()=>void downloadMany(chosen.length?chosen:menu.entry?[menu.entry]:[])}
      rename={()=>(chosen.length===1?chosen[0]:menu.entry)&&startRename((chosen.length===1?chosen[0]:menu.entry)!)}
      copyPath={()=>copyPaths(chosen.length?chosen:menu.entry?[menu.entry]:[])}
      copyRemote={()=>startCopy(chosen.length?chosen:menu.entry?[menu.entry]:[])}
      upload={()=>void request('upload',list.dir)}
      refresh={()=>void request('list',list.dir)}
      remove={()=>void removeMany(chosen.length?chosen:menu.entry?[menu.entry]:[])}/>}
    {copying&&<Modal title="复制到其他服务器" icon={<ArrowRightLeft/>} close={()=>!busy&&setCopying(null)}>
      <form onSubmit={e=>{e.preventDefault();void runCopy()}}>
        <div className="form">
          <p className="hint">将 {copying.files.length===1?`「${copying.files[0].name}」`:`${copying.files.length} 个文件`} 从 {s.host.name} 复制到目标服务器当前可写目录。</p>
          <label>目标服务器
            <select value={copyTo} onChange={e=>{
              const id=e.target.value
              setCopyTo(id)
              const peer=peers.find(p=>p.id===id)
              if(peer)setCopyDir(peer.fileDir||'.')
            }}>
              {peers.map(p=><option key={p.id} value={p.id}>{p.host.name} · {p.host.user}@{p.host.host}</option>)}
            </select>
          </label>
          <label>目标目录
            <input value={copyDir} onChange={e=>setCopyDir(e.target.value)} placeholder="例如 /home/user 或 ." required/>
          </label>
          <p className="hint">默认使用对方文件管理最近打开的目录；填写 . 表示该用户主目录。</p>
        </div>
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={()=>setCopying(null)}>取消</button>
          <button className="btn primary" disabled={busy||!copyTo||!copyDir.trim()}><ArrowRightLeft size={15}/>开始复制</button>
        </footer>
      </form>
    </Modal>}
    {transfer&&<Modal title={transfer.action==='download'?'正在下载':transfer.action==='copy'?'正在复制到其他服务器':'正在上传'} icon={transfer.action==='copy'?<ArrowRightLeft/>:<Upload/>} lock close={()=>{}}>
      <div className="form xfer">
        <div className="between"><b title={transfer.name}>{transfer.name}</b><span>{bytes(transfer.done)}{transfer.total? ' / '+bytes(transfer.total):''}</span></div>
        <div className="meter"><i style={{width:(transfer.total?pct:transfer.done?100:8)+'%'}}/></div>
        <p className="hint">{transfer.count&&transfer.count>1?`第 ${(transfer.index||0)+1} / ${transfer.count} 个文件 · `:''}{transfer.total?pct+'%':'准备传输…'}</p>
      </div>
    </Modal>}
    {editor&&<Modal title={editor.name} icon={<File/>} size="editor" lock={busy}
      actions={api?.openEditor?<IconBtn label="在独立窗口中编辑" disabled={busy} onClick={()=>void popOut()}><AppWindow/></IconBtn>:null}
      close={()=>{if(!editor.dirty||confirm('放弃未保存的修改？'))setEditor(null)}}>
      <div className="form">
        <textarea className="fileEditor" spellCheck={false} value={editor.content}
          onChange={e=>setEditor({...editor,content:e.target.value,dirty:true})}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void saveDoc()}}}/>
        {error&&<p className="error">{error}</p>}
      </div>
      <footer>
        <span className="muted">{bytes(new Blob([editor.content]).size)}{editor.dirty?' · 未保存':''}</span>
        <span className="grow"/>
        <button className="btn" disabled={busy} onClick={()=>{if(!editor.dirty||confirm('放弃未保存的修改？'))setEditor(null)}}>取消</button>
        <button className="btn primary" disabled={busy||!editor.dirty} onClick={()=>void saveDoc()}><Save size={15}/>保存</button>
      </footer>
    </Modal>}
  </div>
}

export function EditorWindow(){
  const [draft,setDraft]=useState<EditorDraft|null>(null)
  const [content,setContent]=useState('')
  const [dirty,setDirty]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  useEffect(()=>{
    let alive=true
    api?.editorDraft?.().then(data=>{
      if(!alive||!data)return
      applyTheme(asTheme(data.theme))
      document.title=data.name+' — Lantern SSH'
      setDraft(data);setContent(data.content);setDirty(false)
    }).catch(e=>setError(errorText(e)))
    return ()=>{alive=false}
  },[])
  useEffect(()=>{
    function ask(e:BeforeUnloadEvent){
      if(!dirty)return
      e.preventDefault()
      e.returnValue=''
    }
    window.addEventListener('beforeunload',ask)
    return ()=>window.removeEventListener('beforeunload',ask)
  },[dirty])
  async function save(){
    if(!draft||busy||!dirty)return
    setBusy(true);setError('')
    try{
      await api!.files(draft.sessionId,'write',draft.path,{content})
      setDirty(false)
      setMessage('已保存')
      await api?.editorSaved?.({sessionId:draft.sessionId,path:draft.path})
      setTimeout(()=>setMessage(''),1600)
    }catch(e){setError(errorText(e))}
    finally{setBusy(false)}
  }
  if(!draft&&!error)return <div className="editorShell"><div className="body"><Empty>正在打开文件…</Empty></div></div>
  if(!draft)return <div className="editorShell"><div className="body"><Empty>{error||'无法打开编辑器'}</Empty></div></div>
  return <div className="editorShell">
    <header><File size={18}/><h1 title={draft.path}>{draft.name}</h1>
      <span className="muted">{bytes(new Blob([content]).size)}{dirty?' · 未保存':message?' · '+message:''}</span></header>
    <div className="body">
      <textarea className="fileEditor" spellCheck={false} autoFocus value={content}
        onChange={e=>{setContent(e.target.value);setDirty(true)}}
        onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save()}}}/>
      {error&&<p className="error">{error}</p>}
    </div>
    <footer>
      <span className="muted">{draft.path}</span>
      <span className="grow"/>
      <button className="btn" disabled={busy} onClick={()=>{if(!dirty||confirm('放弃未保存的修改？'))void api?.window('close')}}>关闭</button>
      <button className="btn primary" disabled={busy||!dirty} onClick={()=>void save()}><Save size={15}/>保存</button>
    </footer>
  </div>
}

function FileMenu({target,close,picked,canCopy,open,download,rename,copyPath,copyRemote,upload,refresh,remove}:{
  target:Menu; close:()=>void; picked:FileEntry[]; canCopy:boolean
  open:()=>void; download:()=>void; rename:()=>void; copyPath:()=>void; copyRemote:()=>void
  upload:()=>void; refresh:()=>void; remove:()=>void
}){
  const ref=useRef<HTMLDivElement>(null)
  const f=target.entry
  const many=picked.length>1
  useLayoutEffect(()=>{
    const el=ref.current!
    const box=el.getBoundingClientRect()
    el.style.left=Math.max(8,Math.min(target.x,window.innerWidth-box.width-8))+'px'
    el.style.top=Math.max(8,Math.min(target.y,window.innerHeight-box.height-8))+'px'
    el.querySelector('button')?.focus({preventScroll:true})
  },[target])
  useLayoutEffect(()=>{
    const outside=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))close()}
    window.addEventListener('pointerdown',outside,true)
    window.addEventListener('resize',close)
    window.addEventListener('blur',close)
    return ()=>{
      window.removeEventListener('pointerdown',outside,true)
      window.removeEventListener('resize',close)
      window.removeEventListener('blur',close)
    }
  },[close])
  const action=(fn:()=>void)=>()=>{close();fn()}
  const files=picked.filter(item=>!item.folder&&!item.link)
  return <div role="menu" ref={ref} className="hostMenu fileMenu" onContextMenu={e=>e.preventDefault()}
    onKeyDown={e=>{if(e.key==='Escape'){close();e.preventDefault()}}}>
    {f?<>
      <div className="hostMenuTitle" title={f.name}>{many?`已选 ${picked.length} 项`:f.name}</div>
      <button role="menuitem" onClick={action(refresh)}><RefreshCw/>刷新</button>
      {!many&&!f.link&&<button role="menuitem" onClick={action(open)}>{f.folder?<FolderOpen/>:<File/>}打开</button>}
      <button role="menuitem" onClick={action(copyPath)}><Copy/>复制路径</button>
      {canCopy&&!!files.length&&<button role="menuitem" onClick={action(copyRemote)}><Server/>复制到其他服务器</button>}
      {!!files.length&&<button role="menuitem" onClick={action(download)}><Download/>下载</button>}
      <button role="menuitem" onClick={action(upload)}><Upload/>上传</button>
      {!many&&!f.link&&<button role="menuitem" onClick={action(rename)}><PencilLine/>重命名</button>}
      <div className="rule"/>
      {(many||!f.link)&&<button role="menuitem" className="danger" onClick={action(remove)}><Trash2/>删除</button>}
    </>:<>
      <button role="menuitem" onClick={action(refresh)}><RefreshCw/>刷新</button>
      <button role="menuitem" onClick={action(copyPath)}><Copy/>复制路径</button>
      <button role="menuitem" onClick={action(upload)}><Upload/>上传</button>
    </>}
  </div>
}
