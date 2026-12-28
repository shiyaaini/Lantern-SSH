import {useState} from 'react'
import {Copy} from 'lucide-react'
import {IconBtn,type Notify} from './common'
import {clipWrite} from './types'

type Tip={title:string;keys:string;detail:string}

const groups:{id:string;label:string;items:Tip[]}[]=[
  {id:'term',label:'终端',items:[
    {title:'复制 / 粘贴',keys:'Ctrl+Shift+C / V',detail:'有鼠标选区时复制选区；没有选区时会复制当前屏幕（方便 Vim 里 ggVG 后仍能拷屏）。也可右键「复制当前屏幕」。不要用 Ctrl+C，那会中断程序。'},
    {title:'中断当前命令',keys:'Ctrl+C',detail:'向远程发送中断信号。正在跑的命令会被停掉。'},
    {title:'清屏',keys:'Ctrl+L',detail:'只清屏幕，不结束会话。也可以输入 clear 再回车。'},
    {title:'到行首 / 行尾',keys:'Ctrl+A / Ctrl+E',detail:'光标跳到当前输入行的开头或结尾。'},
    {title:'删除整行输入',keys:'Ctrl+U',detail:'删掉光标前的全部内容。适合命令输错要整行重来。'},
    {title:'删除前一个单词',keys:'Ctrl+W',detail:'和 Linux 终端一样，删掉光标前的一个词。关闭标签请用 Ctrl+Shift+W。'},
    {title:'删除到行尾',keys:'Ctrl+K',detail:'删掉光标后到行尾的内容。搜索主机请用 Ctrl+Shift+K。'},
    {title:'按词移动',keys:'Alt+B / Alt+F',detail:'向后 / 向前跳一个单词，对应 readline 的 Meta 键。'},
    {title:'上一命令',keys:'↑ 或 Ctrl+P',detail:'终端内翻远程 shell 历史。命令栏里用 ↑↓ 翻本机保存的历史。'},
    {title:'中键粘贴',keys:'鼠标中键',detail:'粘贴最近一次在终端里选中的文本（X11 主选区习惯）。'},
    {title:'退出 / 结束输入',keys:'Ctrl+D',detail:'发送文件结束。空命令行时通常会退出当前 shell。'},
  ]},
  {id:'select',label:'选择删除',items:[
    {title:'删掉当前这一行',keys:'Ctrl+U',detail:'终端里没有资源管理器那种「全选再 Delete」。要清掉正在输入的命令，用 Ctrl+U。'},
    {title:'清空整屏输出',keys:'Ctrl+L',detail:'只是把已显示的输出滚出视野，文件和历史都还在。'},
    {title:'停掉占满屏幕的程序',keys:'q 或 Ctrl+C',detail:'less、man、htop 等多用 q 退出。卡死时再试 Ctrl+C。'},
    {title:'Vim 里全选后删除',keys:'Esc → ggVG → d',detail:'先按 Esc 回到普通模式，gg 到文件头，V 行选，G 到文件尾，再按 d 删除。可视选区由终端自动抬升对比度，浅底也能看清文字。'},
    {title:'Vim 一键清空文件',keys:':%d',detail:'Esc 后输入 :%d 再回车，删除缓冲区全部内容。不保存退出用 :q!。'},
    {title:'文件管理全选删除',keys:'Ctrl+A → Delete',detail:'先点一下文件列表（不要点路径框），Ctrl+A 全选，Delete 删除。文件夹必须为空才能删。'},
  ]},
  {id:'vim',label:'Vim',items:[
    {title:'进入输入',keys:'i',detail:'在光标前插入。a 在光标后插入，o 在下方新开一行。'},
    {title:'回到命令模式',keys:'Esc',detail:'所有保存、退出、删除都要先回到普通模式。卡在输入里时连按几下 Esc。'},
    {title:'保存并退出',keys:':wq',detail:'Esc 后输入 :wq 回车。只保存不退出用 :w。'},
    {title:'放弃修改退出',keys:':q!',detail:'不保存，强制离开。只读打开时也常用这个。'},
    {title:'删一行 / 复制一行',keys:'dd / yy',detail:'普通模式下 dd 删除当前行，yy 复制当前行，p 粘贴到下一行。'},
    {title:'撤销',keys:'u',detail:'普通模式下撤销上一步。Ctrl+R 重做。'},
    {title:'查找',keys:'/文字',detail:'普通模式输入 / 再输入要找的内容，回车。n 下一个，N 上一个。'},
    {title:'跳到文件头 / 尾',keys:'gg / G',detail:'gg 第一行，G 最后一行。配合 V 可以选中大段文本。'},
  ]},
  {id:'files',label:'文件管理',items:[
    {title:'选中文件',keys:'单击 / Ctrl / Shift',detail:'单击选中一项，Ctrl 加减选，Shift 连选。选中行会高亮。'},
    {title:'全选',keys:'Ctrl+A',detail:'焦点在文件列表时全选当前目录。终端里 Ctrl+A 仍是到行首。'},
    {title:'打开 / 编辑',keys:'双击 或 Enter',detail:'目录进入下一级。文本文件打开编辑器，其它文件走下载。'},
    {title:'面包屑跳转',keys:'点击路径段',detail:'点路径中的某一级可快速回到该目录；双击路径栏可手动输入完整路径。'},
    {title:'复制路径',keys:'路径栏右键',detail:'在面包屑上右键可复制路径或进入编辑；编辑状态下右键支持剪切、复制、粘贴和全选。'},
    {title:'压缩 / 解压',keys:'文件右键',detail:'可打包为 tar.gz 或 zip。选中压缩包可解压到当前目录或新建同名文件夹。'},
    {title:'重命名 / 删除',keys:'F2 / Delete',detail:'单选时 F2 重命名。Delete 可删当前选中的多项。'},
    {title:'上传',keys:'拖入 或 右键上传',detail:'把本机文件拖到列表即可。空白处右键也可上传。'},
  ]},
  {id:'app',label:'本软件',items:[
    {title:'新建连接',keys:'Ctrl+Shift+T',detail:'打开新建主机对话框。已保存的主机请双击连接。Ctrl+T 会交给远程终端（交换字符）。'},
    {title:'搜索主机',keys:'Ctrl+Shift+K',detail:'焦点跳到左侧主机搜索框。终端里 Ctrl+K 仍是删到行尾。'},
    {title:'查找终端输出',keys:'Ctrl+Shift+F',detail:'在当前会话的终端缓冲里搜索。终端里 Ctrl+F 仍是光标前进。'},
    {title:'关闭会话',keys:'Ctrl+Shift+W',detail:'关掉当前标签。终端里 Ctrl+W 仍是删除前一个单词。'},
    {title:'命令栏历史',keys:'↑ / ↓',detail:'在底部命令栏里翻本机保存过的命令，Enter 整行发送。'},
  ]},
]

export function Tips({toast}:{toast:Notify}){
  const [group,setGroup]=useState(groups[0].id)
  const current=groups.find(g=>g.id===group)??groups[0]
  return <div className="tips">
    <nav className="tipsNav" aria-label="使用技巧分类">
      {groups.map(g=><button key={g.id} className={g.id===group?'chosen':''} onClick={()=>setGroup(g.id)}>{g.label}</button>)}
    </nav>
    <div className="tipsList">
      {current.items.map(tip=><div className="tip" key={tip.title}>
        <div>
          <b>{tip.title}</b>
          <p>{tip.detail}</p>
        </div>
        <kbd>{tip.keys}</kbd>
        <IconBtn label="复制快捷键" onClick={()=>void clipWrite(tip.keys).then(ok=>toast(ok?'已复制':'无法写入剪贴板'))}><Copy/></IconBtn>
      </div>)}
    </div>
  </div>
}
