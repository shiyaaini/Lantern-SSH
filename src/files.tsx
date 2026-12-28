import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState,type MouseEvent,type RefObject} from 'react'
import {Archive,ArchiveRestore,ArrowRightLeft,ArrowUp,AppWindow,ClipboardPaste,Copy,Download,File,FileArchive,Folder,FolderArchive,FolderOpen,FolderPlus,PencilLine,Play,RefreshCw,Save,Scissors,Server,Trash2,Upload} from 'lucide-react'
import {Empty,IconBtn,Modal,type Notify} from './common'
import {CodeEditor} from './codeEditor'
import {api,bytes,clipRead,clipWrite,errorText,type EditorDraft,type FileEntry,type FileList,type FileProgress,type LogEntry} from './types'
import type {Session} from './session'
import {applyTheme,asTheme} from './theme'

const shellQuote=(value:string)=>"'"+value.replaceAll("'","'\\''")+"'"
type ArchiveKind='tar.gz'|'tar.bz2'|'tar.xz'|'tar'|'zip'|'gz'
function archiveKind(name:string):ArchiveKind|null{
  const n=name.toLowerCase()
  if(n.endsWith('.tar.gz')||n.endsWith('.tgz'))return 'tar.gz'
  if(n.endsWith('.tar.bz2')||n.endsWith('.tbz2')||n.endsWith('.tbz'))return 'tar.bz2'
  if(n.endsWith('.tar.xz')||n.endsWith('.txz'))return 'tar.xz'
  if(n.endsWith('.tar'))return 'tar'
  if(n.endsWith('.zip'))return 'zip'
  if(n.endsWith('.gz'))return 'gz'
  return null
}
function stripArchiveName(name:string){
  return name.replace(/\.tar\.gz$/i,'').replace(/\.tgz$/i,'').replace(/\.tar\.bz2$/i,'')
    .replace(/\.tbz2?$/i,'').replace(/\.tar\.xz$/i,'').replace(/\.txz$/i,'')
    .replace(/\.tar$/i,'').replace(/\.zip$/i,'').replace(/\.gz$/i,'')||'extracted'
}
type ArchiveJob={
  title:string
  detail:string
  code:string
  outName?:string
}
function compressJob(dir:string,items:FileEntry[],format:'tar.gz'|'zip'):ArchiveJob{
  const names=items.map(i=>i.name)
  const label=names.length===1?names[0]:names.length+' 个项目'
  const out=names.length===1
    ?(format==='zip'?names[0]+'.zip':names[0]+'.tar.gz')
    :(format==='zip'?'archive.zip':'archive.tar.gz')
  const list=names.map(shellQuote).join(' ')
  const code=format==='zip'
    ?`set -eu
cd ${shellQuote(dir)}
out=${shellQuote(out)}
if [ -e "$out" ]; then echo "目标已存在: $out" >&2; exit 1; fi
command -v zip >/dev/null || { echo "未找到 zip 命令，请先安装 zip" >&2; exit 1; }
zip -r "$out" ${list}
ls -lh -- "$out"`
    :`set -eu
cd ${shellQuote(dir)}
out=${shellQuote(out)}
if [ -e "$out" ]; then echo "目标已存在: $out" >&2; exit 1; fi
tar -czf "$out" -- ${list}
ls -lh -- "$out"`
  return {
    title:format==='zip'?'压缩为 zip':'压缩为 tar.gz',
    detail:`在 ${dir} 将「${label}」打包为 ${out}。若同名文件已存在则中止。`,
    code,outName:out,
  }
}
function extractJob(dir:string,file:FileEntry,intoFolder:boolean):ArchiveJob|null{
  const kind=archiveKind(file.name)
  if(!kind)return null
  const src=shellQuote(file.name)
  if(kind==='gz'){
    return {
      title:'解压 gz',
      detail:`在 ${dir} 解压「${file.name}」，保留原 .gz 文件。`,
      code:`set -eu
cd ${shellQuote(dir)}
command -v gunzip >/dev/null || { echo "未找到 gunzip 命令" >&2; exit 1; }
gunzip -k -- ${src}
ls -lh -- ${shellQuote(stripArchiveName(file.name))} ${src}`,
    }
  }
  const folder=stripArchiveName(file.name)
  const dest=intoFolder?folder:'.'
  const prep=intoFolder
    ?`dest=${shellQuote(folder)}
if [ -e "$dest" ]; then echo "目标目录已存在: $dest" >&2; exit 1; fi
mkdir -p -- "$dest"`
    :`dest=.`
  let unpack=''
  if(kind==='zip'){
    unpack=`command -v unzip >/dev/null || { echo "未找到 unzip 命令，请先安装 unzip" >&2; exit 1; }
unzip -o ${src} -d "$dest"`
  }else{
    const flag=kind==='tar.gz'?'-xzf':kind==='tar.bz2'?'-xjf':kind==='tar.xz'?'-xJf':'-xf'
    unpack=`tar ${flag} ${src} -C "$dest"`
  }
  return {
    title:intoFolder?'解压到新文件夹':'解压到当前目录',
    detail:intoFolder
      ?`在 ${dir} 创建「${folder}」并解压「${file.name}」。`
      :`在 ${dir} 直接解压「${file.name}」到当前目录。`,
    code:`set -eu
cd ${shellQuote(dir)}
${prep}
${unpack}
ls -lah -- "$dest" | head`,
    outName:intoFolder?folder:undefined,
  }
}

const textName=/^(Dockerfile|Makefile|LICENSE|README(\.(md|txt))?|Jenkinsfile|Gemfile(\.lock)?|Procfile|Pipfile(\.lock)?|Caddyfile|Vagrantfile|Brewfile|hosts|hostname|fstab|passwd|group|shadow|sudoers|environment|crontab|sources\.list)$/i
const textDotfile=/^\.(bashrc|bash_profile|bash_logout|bash_aliases|zshrc|zprofile|zshenv|zlogin|profile|vimrc|gvimrc|nanorc|gitconfig|npmrc|yarnrc|inputrc|curlrc|wgetrc|selected_editor|xprofile|xsession|Xresources|Xdefaults|imwheelrc|dircolors|exports|functions|aliases)$/i
const textExt=/\.(txt|md|markdown|json|xml|html?|css|scss|less|jsx?|tsx?|mjs|cjs|py|rb|go|rs|java|c|cc|cpp|h|hpp|cs|php|sh|bash|zsh|ps1|bat|cmd|ya?ml|toml|ini|conf|cfg|log|csv|sql|vue|svelte|kt|swift|lua|r|env|gitignore|dockerignore|editorconfig|properties|svg|list|rc|service|timer|socket|mount|path|target|desktop|pkla|policy|rules|hook|profile|bashrc|zshrc|vimrc|npmrc|yarnrc|inputrc)$/i
export const isDocument=(name:string)=>{
  const base=name.split(/[/\\]/).pop()||name
  return textExt.test(base)||textName.test(base)||textDotfile.test(base)
}

/** 把绝对路径拆成可点击的面包屑段，例如 /home/a → / · home · a */
function pathCrumbs(dir:string){
  if(!dir||dir==='/')return [{label:'/',path:'/'}]
  const parts=dir.split('/').filter(Boolean)
  const crumbs=[{label:'/',path:'/'}]
  let acc=''
  for(const part of parts){
    acc+='/'+part
    crumbs.push({label:part,path:acc})
  }
  return crumbs
}

type Transfer=FileProgress&{index?:number;count?:number}
type Editor={path:string;name:string;content:string;dirty:boolean}
type Menu={entry?:FileEntry; x:number; y:number}
type PathMenuState={x:number;y:number;value:string;editing:boolean}
type CopyTarget={files:FileEntry[]}

export function Files({s,peers=[],toast,record}:{s:Session;peers?:Session[];toast:Notify;record?:(entry:LogEntry)=>void}){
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
  const [editingPath,setEditingPath]=useState(false)
  const [pathMenu,setPathMenu]=useState<PathMenuState|null>(null)
  const [archive,setArchive]=useState<ArchiveJob|null>(null)
  const renameLock=useRef(false)
  const pathInput=useRef<HTMLInputElement>(null)
  const pathMenuOpen=useRef(false)
  pathMenuOpen.current=!!pathMenu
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
  useEffect(()=>{if(editingPath)pathInput.current?.select()},[editingPath])
  const parent=list.dir.split('/').slice(0,-1).join('/')||'/'
  const crumbs=useMemo(()=>pathCrumbs(list.dir),[list.dir])
  const pct=transfer&&transfer.total>0?Math.min(100,Math.round(transfer.done/transfer.total*100)):0
  function goDir(dir:string){
    if(loading||busy||dir===list.dir)return
    setEditingPath(false)
    void request('list',dir)
  }
  function beginEditPath(){
    setPathMenu(null)
    setPath(list.dir||path)
    setEditingPath(true)
  }
  function openPathMenu(e:MouseEvent,value:string,editing:boolean){
    e.preventDefault()
    e.stopPropagation()
    setMenu(null)
    setPathMenu({x:e.clientX,y:e.clientY,value,editing})
  }
  function startArchive(job:ArchiveJob|null){
    if(!job){toast('无法识别压缩包格式');return}
    if(s.job){toast('已有任务在运行，请先结束或关闭');return}
    if(busy||loading){toast('请等待当前文件操作完成');return}
    setArchive(job)
  }
  function archiveSelection(format:'tar.gz'|'zip'){
    const items=chosen.length?chosen:menu?.entry?[menu.entry]:[]
    const targets=items.filter(f=>!f.link)
    if(!targets.length){toast('请选择要压缩的文件或文件夹');return}
    startArchive(compressJob(list.dir,targets,format))
  }
  function extractSelection(intoFolder:boolean){
    const item=(chosen.length===1?chosen[0]:menu?.entry)||undefined
    if(!item||item.folder||item.link){toast('请选择一个压缩包文件');return}
    startArchive(extractJob(list.dir,item,intoFolder))
  }
  function selectAllFiles(e?:{preventDefault():void;stopPropagation():void}){
    e?.preventDefault()
    e?.stopPropagation()
    window.getSelection()?.removeAllRanges()
    setPicked(rows.map(r=>r.name))
    box.current?.focus()
  }
  return <div className={'files'+(hover?' dropTarget':'')} tabIndex={0} ref={box}
    onMouseDown={e=>{
      if((e.target as HTMLElement).closest('input,textarea,.modal'))return
      // 避免行内 button 抢走焦点，否则 Ctrl+A 会变成浏览器全选文字
      if((e.target as HTMLElement).closest('.filerow button,.filerow'))e.preventDefault()
      box.current?.focus()
    }}
    onClick={e=>{if(!(e.target as HTMLElement).closest('.filerow,.fileMenu,.filebar')){setPicked([]);setMenu(null)}}}
    onContextMenu={e=>{
      if((e.target as HTMLElement).closest('.filerow,.fileMenu,.filebar,.modal'))return
      e.preventDefault()
      setPicked([]);setMenu({x:e.clientX,y:e.clientY})
    }}
    onKeyDownCapture={e=>{
      if(renaming||(e.target as HTMLElement).closest('input,textarea'))return
      if((e.ctrlKey||e.metaKey)&&(e.code==='KeyA'||e.key.toLowerCase()==='a'))selectAllFiles(e)
    }}
    onKeyDown={e=>{
      if(renaming||(e.target as HTMLElement).closest('input,textarea'))return
      if((e.ctrlKey||e.metaKey)&&(e.code==='KeyA'||e.key.toLowerCase()==='a')){
        selectAllFiles(e)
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
      <IconBtn label="上一级" disabled={loading||busy||list.dir==='/'} onClick={()=>goDir(parent)}><ArrowUp/></IconBtn>
      {editingPath||!list.dir?<input ref={pathInput} aria-label="远程目录" value={path}
        onChange={e=>setPath(e.target.value)}
        onContextMenu={e=>openPathMenu(e,path,true)}
        onBlur={()=>{
          window.setTimeout(()=>{
            if(pathMenuOpen.current||document.activeElement===pathInput.current)return
            setPath(list.dir||path);setEditingPath(false)
          },0)
        }}
        onKeyDown={e=>{
          if(e.key==='Enter'){e.preventDefault();setEditingPath(false);void request('list',path)}
          if(e.key==='Escape'){e.preventDefault();setPath(list.dir||'');setEditingPath(false)}
        }}/>:
      <nav className="crumbs" aria-label="远程目录" title="点击跳转上级；右键复制路径；双击编辑"
        onDoubleClick={e=>{e.preventDefault();beginEditPath()}}
        onContextMenu={e=>{
          const btn=(e.target as HTMLElement).closest('button[data-path]') as HTMLButtonElement|null
          openPathMenu(e,btn?.dataset.path||list.dir,false)
        }}>
        {crumbs.map((crumb,i)=>{
          const last=i===crumbs.length-1
          return <Fragment key={crumb.path+(i?crumb.label:'root')}>
            {i>1&&<span className="sep" aria-hidden>/</span>}
            <button type="button" className={last?'here':''} disabled={loading||busy||last}
              data-path={crumb.path} title={crumb.path} onClick={()=>goDir(crumb.path)}>{crumb.label}</button>
          </Fragment>
        })}
      </nav>}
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
      compressTar={()=>archiveSelection('tar.gz')}
      compressZip={()=>archiveSelection('zip')}
      extractHere={()=>extractSelection(false)}
      extractFolder={()=>extractSelection(true)}
      upload={()=>void request('upload',list.dir)}
      refresh={()=>void request('list',list.dir)}
      remove={()=>void removeMany(chosen.length?chosen:menu.entry?[menu.entry]:[])}/>}
    {pathMenu&&<PathMenu pos={pathMenu} input={pathInput} path={path} setPath={setPath}
      toast={toast} close={()=>setPathMenu(null)} onEdit={beginEditPath}/>}
    {archive&&<ArchiveModal s={s} job={archive} toast={toast} record={record}
      close={()=>setArchive(null)}
      done={()=>void refresh().catch(()=>{})}/>}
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
        <CodeEditor filename={editor.name} value={editor.content} autoFocus
          onChange={content=>setEditor(prev=>prev?{...prev,content,dirty:true}:prev)}
          onSave={()=>void saveDoc()}/>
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
      <CodeEditor filename={draft.name} value={content} autoFocus
        onChange={text=>{setContent(text);setDirty(true)}}
        onSave={()=>void save()}/>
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

function PathMenu({pos,input,path,setPath,toast,close,onEdit}:{
  pos:PathMenuState; input:RefObject<HTMLInputElement|null>; path:string
  setPath:(value:string)=>void; toast:Notify; close:()=>void; onEdit:()=>void
}){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    const box=el.getBoundingClientRect()
    el.style.left=Math.max(8,Math.min(pos.x,window.innerWidth-box.width-8))+'px'
    el.style.top=Math.max(8,Math.min(pos.y,window.innerHeight-box.height-8))+'px'
    el.querySelector('button')?.focus({preventScroll:true})
  },[pos])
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
  function selected(){
    const el=input.current
    if(!el)return {start:0,end:0,text:''}
    const start=el.selectionStart??0, end=el.selectionEnd??0
    return {start,end,text:el.value.slice(start,end)}
  }
  function restore(cursor:number,end=cursor){
    requestAnimationFrame(()=>{
      const el=input.current
      if(!el)return
      el.focus()
      el.setSelectionRange(cursor,end)
    })
  }
  const range=pos.editing?selected():{start:0,end:0,text:''}
  const hasSelection=range.text.length>0
  return <div role="menu" ref={ref} className="hostMenu fileMenu pathMenu"
    onMouseDown={e=>e.preventDefault()} onContextMenu={e=>e.preventDefault()}
    onKeyDown={e=>{if(e.key==='Escape'){close();e.preventDefault()}}}>
    {pos.editing?<>
      <button role="menuitem" disabled={!hasSelection} onClick={()=>{
        const {start,end,text}=selected()
        if(!text)return
        close()
        void clipWrite(text).then(ok=>{
          if(!ok){toast('无法写入剪贴板');return}
          setPath(path.slice(0,start)+path.slice(end))
          restore(start)
        })
      }}><Scissors/>剪切<span className="accel">Ctrl+X</span></button>
      <button role="menuitem" disabled={!hasSelection} onClick={()=>{
        const {text}=selected()
        if(!text)return
        close()
        void clipWrite(text).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))
      }}><Copy/>复制<span className="accel">Ctrl+C</span></button>
      <button role="menuitem" onClick={()=>{
        const {start,end}=selected()
        close()
        void clipRead().then(text=>{
          if(!text){toast('剪贴板为空');return}
          setPath(path.slice(0,start)+text+path.slice(end))
          restore(start+text.length)
        })
      }}><ClipboardPaste/>粘贴<span className="accel">Ctrl+V</span></button>
      <div className="rule"/>
      <button role="menuitem" onClick={()=>{
        close()
        restore(0,path.length)
      }}>全选<span className="accel">Ctrl+A</span></button>
    </>:<>
      <button role="menuitem" disabled={!pos.value} onClick={()=>{
        close()
        void clipWrite(pos.value).then(ok=>toast(ok?'已复制路径':'无法写入剪贴板'))
      }}><Copy/>复制路径<span className="accel">Ctrl+C</span></button>
      <button role="menuitem" onClick={()=>{close();onEdit()}}><PencilLine/>编辑路径</button>
      <button role="menuitem" onClick={()=>{close();onEdit()}}>全选<span className="accel">Ctrl+A</span></button>
    </>}
  </div>
}

function ArchiveModal({s,job,toast,record,close,done}:{
  s:Session; job:ArchiveJob; toast:Notify; record?:(entry:LogEntry)=>void
  close:()=>void; done:()=>void
}){
  const [phase,setPhase]=useState<'check'|'active'|'done'|'failed'>('check')
  const [script,setScript]=useState(job.code)
  const [log,setLog]=useState('')
  const logBox=useRef<HTMLPreElement>(null)
  const running=phase==='active'
  useEffect(()=>{if(logBox.current)logBox.current.scrollTop=logBox.current.scrollHeight},[log,phase])
  useEffect(()=>{
    if(phase!=='active')return
    let finished=false
    const finish=(ok:boolean)=>{
      if(finished)return
      finished=true
      s.job=undefined
      const status=ok?'完成':'失败'
      record?.({host:s.host.name,name:job.title,time:new Date().toLocaleString(),status,recipe:'archive',code:script})
      setPhase(ok?'done':'failed')
      if(ok){toast(job.title+'完成');done()}
      else toast(job.title+'失败')
    }
    setLog('')
    s.job=(type,data)=>{
      if(type==='output')setLog(prev=>(prev+data).slice(-48000))
      if(type==='exit'){
        if(data.code!=null)setLog(prev=>(prev+'\n退出码 '+data.code).slice(-48000))
        setTimeout(()=>finish(data.code===0),30)
      }
    }
    api!.run(s.id,script,80,24).catch(e=>{
      setLog(errorText(e))
      finish(false)
    })
    return ()=>{s.job=undefined}
  },[phase])
  return <Modal title={job.title} icon={job.title.includes('解压')?<ArchiveRestore/>:<FileArchive/>}
    close={()=>{if(!running)close()}} lock={running} wide>
    <div className="form task">
      <div className="target"><Server size={16}/><b>{s.host.name}</b><span>{s.host.user}@{s.host.host}:{s.host.port}</span></div>
      {phase==='check'?<>
        <p className="hint">{job.detail}</p>
        <div className="between">命令预览 · 当前登录用户
          <IconBtn label="复制脚本" onClick={()=>void clipWrite(script).then(ok=>toast(ok?'脚本已复制':'无法写入剪贴板'))}><Copy/></IconBtn>
        </div>
        <textarea className="script" value={script} onChange={e=>setScript(e.target.value)} spellCheck={false}/>
        <p className="hint">确认后在远端执行。需要 zip / unzip 时请确保服务器已安装。</p>
      </>:
        <pre className="script archiveLog" ref={logBox}>{log||(running?'正在执行…':'')}</pre>}
    </div>
    <footer>
      {phase==='check'?<>
        <button className="btn" onClick={close}>取消</button>
        <button className="btn primary" disabled={!script.trim()||s.state!=='ready'} onClick={()=>setPhase('active')}>
          <Play size={15}/>确认执行
        </button>
      </>:<>
        <button className="btn" disabled={running} onClick={close}>{running?'执行中…':'关闭'}</button>
      </>}
    </footer>
  </Modal>
}

function FileMenu({target,close,picked,canCopy,open,download,rename,copyPath,copyRemote,compressTar,compressZip,extractHere,extractFolder,upload,refresh,remove}:{
  target:Menu; close:()=>void; picked:FileEntry[]; canCopy:boolean
  open:()=>void; download:()=>void; rename:()=>void; copyPath:()=>void; copyRemote:()=>void
  compressTar:()=>void; compressZip:()=>void; extractHere:()=>void; extractFolder:()=>void
  upload:()=>void; refresh:()=>void; remove:()=>void
}){
  const ref=useRef<HTMLDivElement>(null)
  const f=target.entry
  const many=picked.length>1
  const packable=picked.filter(item=>!item.link)
  const single=picked.length===1?picked[0]:(!many?f:undefined)
  const archive=single&&!single.folder&&!single.link?archiveKind(single.name):null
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
      {!!packable.length&&<>
        <div className="rule"/>
        <button role="menuitem" onClick={action(compressTar)}><FileArchive/>压缩为 tar.gz</button>
        <button role="menuitem" onClick={action(compressZip)}><Archive/>压缩为 zip</button>
      </>}
      {!!archive&&<>
        <div className="rule"/>
        <button role="menuitem" onClick={action(extractHere)}><ArchiveRestore/>解压到当前目录</button>
        {archive!=='gz'&&<button role="menuitem" onClick={action(extractFolder)}><FolderArchive/>解压到新文件夹</button>}
      </>}
      <div className="rule"/>
      {(many||!f.link)&&<button role="menuitem" className="danger" onClick={action(remove)}><Trash2/>删除</button>}
    </>:<>
      <button role="menuitem" onClick={action(refresh)}><RefreshCw/>刷新</button>
      <button role="menuitem" onClick={action(copyPath)}><Copy/>复制路径</button>
      <button role="menuitem" onClick={action(upload)}><Upload/>上传</button>
    </>}
  </div>
}
