import {useLayoutEffect, useRef} from 'react'
import {Copy, Download, PencilLine, Plug, SquareTerminal, Trash2, Unplug} from 'lucide-react'
import type {Host} from './types'
import type {Session} from './session'

export type HostMenuTarget = {host:Host; x:number; y:number; trigger:HTMLElement}

type Props = {
  target:HostMenuTarget
  session?:Session
  close:()=>void
  connect:()=>void
  exportProfile?:()=>void
  disconnect:()=>void
  edit:()=>void
  remove:()=>void
  copy:()=>void
}

export function HostMenu({target,session,close,connect,exportProfile,disconnect,edit,remove,copy}:Props) {
  const ref=useRef<HTMLDivElement>(null)
  const online=!!session && session.state!=='closed'
  useLayoutEffect(()=>{
    const el=ref.current!
    const bounds=el.getBoundingClientRect()
    const workspace=el.closest('main')!.querySelector('.workspace')!.getBoundingClientRect()
    el.style.left=Math.max(6,Math.min(target.x,workspace.right-bounds.width-6))+'px'
    el.style.top=Math.max(workspace.top+5,Math.min(target.y,workspace.bottom-bounds.height-5))+'px'
    el.querySelector('button')?.focus({preventScroll:true})
  },[target,session?.state])
  useLayoutEffect(()=>{
    const outside=(e:PointerEvent)=>{
      const node=e.target as Element
      if(!ref.current?.contains(node) && !node.closest('.hostMore'))close()
    }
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
  return <div role="menu" id="host-actions" aria-label={target.host.name+' 的操作'}
    ref={ref} className="hostMenu" onContextMenu={e=>e.preventDefault()}
    onKeyDown={e=>{
      const items=Array.from(e.currentTarget.querySelectorAll('button'))
      const i=items.indexOf(document.activeElement as HTMLButtonElement)
      if(e.key==='Escape'||e.key==='Tab'){
        close()
        target.trigger.focus({preventScroll:true})
      }else if(e.key==='ArrowDown')items[(i+1)%items.length].focus()
      else if(e.key==='ArrowUp')items[(i+items.length-1)%items.length].focus()
      else if(e.key==='Home')items[0].focus()
      else if(e.key==='End')items.at(-1)?.focus()
      else return
      e.stopPropagation()
      e.preventDefault()
    }}>
    <div className="hostMenuTitle" title={target.host.name}>{target.host.name}</div>
    <button role="menuitem" onClick={action(connect)}>
      {online?<SquareTerminal/>:<Plug/>}{online?'切换到会话':session?'重新连接':'连接主机'}
    </button>
    {exportProfile&&<button role="menuitem" onClick={action(exportProfile)}><Download/>导出主机</button>}
    {session&&<button role="menuitem" onClick={action(disconnect)}><Unplug/>
      {session.state==='closed'?'关闭会话':session.state==='connecting'?'取消连接':'断开连接'}
    </button>}
    <div className="rule"/>
    <button role="menuitem" onClick={action(edit)}><PencilLine/>编辑主机</button>
    <button role="menuitem" onClick={action(copy)}><Copy/>复制地址</button>
    <div className="rule"/>
    <button role="menuitem" className="danger" onClick={action(remove)}><Trash2/>删除主机</button>
  </div>
}
