import {useEffect, useRef, useState, type CSSProperties} from 'react'
import {read} from './types'

type Panel = 'left' | 'monitor' | 'ai' | 'quick' | 'dock'
type Sizes = Partial<Record<Panel, number>>
const labels = {
  left:'主机列表宽度', monitor:'系统监控宽度', ai:'AI 助手宽度', quick:'快捷操作高度', dock:'底部工具区高度'
}
const clamp = (value:number, min:number, max:number) => Math.max(min, Math.min(Math.round(value), max))
const viewport = () => ({width:Math.max(960, window.innerWidth), height:Math.max(600, window.innerHeight)})

type SplitProps = {
  panel:Panel; value:number; min:number; max:number
  set:(size?:number)=>void
}

function Splitter({panel,value,min,max,set}:SplitProps) {
  const horizontal = panel==='dock' || panel==='quick'
  const edge = horizontal ? 'bottom' : panel==='left' ? 'left' : 'right'
  const direction = edge==='left' ? 1 : -1
  const start = useRef<{pointer:number; coordinate:number; value:number} | null>(null)
  const label = labels[panel]
  return <div className={'splitter split-'+edge} role="separator" tabIndex={0}
    aria-label={label} aria-orientation={horizontal?'horizontal':'vertical'}
    aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
    title={'拖动调整'+label+'，双击恢复默认'}
    onPointerDown={e=>{
      if(e.button!==0 || !e.isPrimary)return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.classList.add('dragging')
      start.current={pointer:e.pointerId,coordinate:horizontal?e.clientY:e.clientX,value}
    }}
    onPointerMove={e=>{
      const origin=start.current
      if(!origin || origin.pointer!==e.pointerId)return
      const delta=(horizontal?e.clientY:e.clientX)-origin.coordinate
      set(clamp(origin.value+direction*delta,min,max))
    }}
    onLostPointerCapture={e=>{
      start.current=null
      e.currentTarget.classList.remove('dragging')
    }}
    onDoubleClick={()=>set()}
    onKeyDown={e=>{
      const step=e.key===(horizontal?'ArrowUp':'ArrowLeft')?-1:e.key===(horizontal?'ArrowDown':'ArrowRight')?1:0
      if(step) set(clamp(value+step*direction*(e.shiftKey?40:10),min,max))
      else if(e.key==='Home')set(min)
      else if(e.key==='End')set(max)
      else if(e.key==='Enter')set()
      else return
      e.preventDefault()
    }}
  />
}

export function useLayout(leftVisible:boolean, view:'monitor'|'ai'|'none', tab:number) {
  const [sizes,update]=useState<Sizes>(()=>read('panelSizes',{}))
  const [{width,height},measure]=useState(viewport)
  useEffect(()=>{
    const resize=()=>measure(viewport())
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])
  useEffect(()=>{localStorage.setItem('panelSizes',JSON.stringify(sizes))},[sizes])

  // Constrain the visible panes without overwriting the saved sizes on a smaller screen.
  const compact=width<=1220
  const defaultLeft=width<=1090?192:compact?205:clamp(width*.175,217,282)
  const defaultRight=view==='ai' ? (compact?290:clamp(width*.25,320,440))
    : width<=1090?215:compact?226:clamp(width*.201,246,330)
  const available=width-488
  const minRight=view==='none'?0:view==='ai'?260:215
  const left=leftVisible?clamp(sizes.left??defaultLeft,192,available-minRight):0
  const right=view==='none'?0:clamp(sizes[view]??defaultRight,minRight,available-left)
  const bottomPanel=tab===0?'quick':'dock'
  const defaultBottom=tab===0 ?
    (height<=800?210:47+2*clamp(height*.095,68,96)+clamp(height*.03,16,28)+14)
    : clamp(height*.36,230,420)
  const minBottom=tab===0?198:166
  const maxBottom=height-(height<=800?46:52)-31-46-174
  const bottom=clamp(sizes[bottomPanel]??defaultBottom,minBottom,maxBottom)

  function handle(panel:Panel,value:number,min:number,max:number){
    return <Splitter key={panel} panel={panel} value={value} min={min} max={max}
      set={size=>update(prev=>({...prev,[panel]:size}))}/>
  }
  return {
    style:{'--left':left+'px','--right':right+'px','--bottom':bottom+'px'} as CSSProperties,
    left:leftVisible&&handle('left',left,192,available-right),
    right:view!=='none'&&handle(view,right,minRight,available-left),
    bottom:tab>=0&&handle(bottomPanel,bottom,minBottom,maxBottom),
    reset:()=>update({})
  }
}
