import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {clipWrite} from './types'
import {IconBtn,type Notify} from './common'
import {Copy} from 'lucide-react'

export function Markdown({text,toast}:{text:string;toast?:Notify}){
  if(!text.trim())return null
  return <div className="markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a:({href,children})=><a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
        pre:({children})=>{
          const child=Array.isArray(children)?children[0]:children
          const code=child&&typeof child==='object'&&'props' in child?(child as {props:{children?:unknown}}).props.children:''
          const raw=String(Array.isArray(code)?code.join(''):code??'').replace(/\n$/,'')
          return <div className="mdCode">
            <pre><code>{raw}</code></pre>
            {toast&&raw&&<IconBtn label="复制代码" onClick={()=>void clipWrite(raw).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))}><Copy/></IconBtn>}
          </div>
        },
        table:({children})=><div className="mdTable"><table>{children}</table></div>
      }}
    >{text}</ReactMarkdown>
  </div>
}
