import type {ReactNode,ButtonHTMLAttributes} from 'react'
import {useEffect} from 'react'
import {X,ArrowRightLeft,LayoutGrid,Terminal,Box,Power,RotateCcw,Microchip} from 'lucide-react'
import {siDocker,siUbuntu,siDebian,siCentos,siNodedotjs,siNginx,siGit,siRedis} from 'simple-icons'
export type Notify=(text:string)=>void

export function IconBtn({label,children,className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}){
  return <button type="button" title={label} aria-label={label} className={'icon '+className} {...props}>{children}</button>
}
export function Modal({title,icon,children,close,wide=false,size,lock=false,actions}:{
  title:string;icon?:ReactNode;children:ReactNode;close:()=>void;wide?:boolean;size?:'wide'|'editor';lock?:boolean;actions?:ReactNode
}) {
  useEffect(()=>{
    function key(e:KeyboardEvent){ if(e.key==='Escape'&&!lock){e.stopPropagation();close()} }
    document.addEventListener('keydown',key,true)
    return ()=>document.removeEventListener('keydown',key,true)
  },[close,lock])
  const kind=size||(wide?'wide':'')
  return <div className="veil" onMouseDown={e=>{if(!lock&&e.target===e.currentTarget)close()}}>
    <section className={'modal'+(kind?' '+kind:'')} role="dialog" aria-modal="true" aria-label={title}>
      <header>{icon}<h2 title={title}>{title}</h2>{actions}{!lock&&<IconBtn label="关闭" onClick={close}><X/></IconBtn>}</header>
      {children}
    </section>
  </div>
}
const logos:Record<string,[{path:string},string]> = {
  ubuntu:[siUbuntu,'#f47543'],debian:[siDebian,'#f25380'],centos:[siCentos,'#b28aff'],docker:[siDocker,'#249efa'],
  node:[siNodedotjs,'#73cf58'],nginx:[siNginx,'#36c478'],git:[siGit,'#ef634d'],redis:[siRedis,'#ed5453']
}
export function Logo({name,size=30}:{name:string;size?:number}) {
  const key=name.toLowerCase().split(' ')[0]
  const logo=logos[key]
  if(logo)return <svg className="logo" width={size} height={size} viewBox="0 0 24 24" style={{color:logo[1]}}><path fill="currentColor" d={logo[0].path}/></svg>
  if(key==='mirror')return <ArrowRightLeft size={size} className="accent" strokeWidth={2.3}/>
  if(key==='more')return <LayoutGrid size={size-2}/>
  if(key==='reboot')return <RotateCcw size={size} className="accent" strokeWidth={2.3}/>
  if(key==='poweroff')return <Power size={size} color="#e26d6d" strokeWidth={2.3}/>
  if(key==='gpu-reboot')return <span className="logoStack" style={{width:size,height:size}}><Microchip size={size*0.62} color="#b595ff" strokeWidth={2.3}/><RotateCcw size={size*0.55} className="accent" strokeWidth={2.4}/></span>
  if(key==='gpu-poweroff')return <span className="logoStack" style={{width:size,height:size}}><Microchip size={size*0.62} color="#b595ff" strokeWidth={2.3}/><Power size={size*0.55} color="#e26d6d" strokeWidth={2.4}/></span>
  if(key==='bt')return <svg width={size} height={size} viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#2bc570"/><path stroke="white" strokeWidth="2.2" strokeLinejoin="round" fill="none" d="M9 20h14l-3-4H12zM11 14h10l-5-5zM16 9V6M8 24h16M13 20v4m6-4v4"/></svg>
  if(key==='python')return <svg width={size} height={size} viewBox="0 0 32 32">
    <path fill="#549bdd" d="M16 1Q8 1 8 5v4h8v1H5Q1 10 1 16t4 7h2v-4q0-4 5-4h8q4 0 4-4V5q0-4-8-4Z"/>
    <path fill="#ffdc51" d="M16 31q8 0 8-4v-4h-8v-1h11q4 0 4-6t-4-7h-2v3q0 4-5 4h-8q-4 0-4 4v7q0 4 8 4Z"/>
    <circle cx="12" cy="5" r="1.5" fill="#fff"/><circle cx="20" cy="27" r="1.5" fill="#fff"/></svg>
  return key==='ssh'?<Terminal size={size}/>:<Box size={size}/>
}
export function Empty({children}:{children:ReactNode}){return <div className="empty">{children}</div>}

