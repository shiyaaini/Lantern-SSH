import {command, recipes, type Recipe} from './recipes'
import type {Stats} from './types'

// Only complete, known diagnostics qualify. Never try to infer safety from a
// command prefix, individual lines, or the model's description.
const diagnostics = new Set([
  'pwd','whoami','id','hostname','uname','uname -a','uname -r','cat /etc/os-release',
  'uptime','date','df','df -h','df -i','df -h && df -i','free','free -h',
  'ls','ls -l','ls -la','ls -lah','id && pwd && ls -la',
  'ss -lnt','ss -lntu','ss -lntup','ip -br addr','ip route',
  'systemctl --failed --no-pager'
])

export function aiMode(recipe:Recipe,fullAccess:boolean){
  if(fullAccess)return 'full'
  if(recipe.id==='ai'&&recipe.privileged===false&&diagnostics.has(recipe.code))return 'read'
  return 'review'
}

export type TaskResult = {status:'已取消'|'完成'|'失败'; output?:string; edited?:string; mirror?:string}
export type TaskOptions = {
  allowFull?:boolean
  mirror?:string
  onResult?:(result:TaskResult)=>void
}
export type AssistantTask = TaskOptions & {mode:ReturnType<typeof aiMode>}
export type Part = {text:string; code?:boolean; task?:Recipe; result?:TaskResult; mirror?:string}
export type Reply = {role:'assistant'; content:string; parts:Part[]; automatic?:number}

// A single, closed action fence is distinct from Markdown samples. Even a
// tagged action goes through the same local permission check as a button.
export function modelReply(content:string):Reply {
  const parts:Part[]=[]
  const chunks=content.replace(/\r\n/g,'\n').split('```')
  const lantern:number[]=[]
  for(let i=0;i<chunks.length;i++){
    const chunk=chunks[i]
    if(i%2===0){
      if(chunk)parts.push({text:chunk})
      continue
    }
    const header=chunk.match(/^([ \t]*[\w.+-]*[ \t]*)\n/)
    const language=header?.[1].trim().toLowerCase()||''
    const text=chunk.slice(header?.[0].length||0).trim()
    const part:Part={text,code:true}
    if(header&&i+1<chunks.length&&text&&['','bash','sh','shell','zsh','lantern-run'].includes(language)){
      part.task=command('AI 命令',text,true)
      if(language==='lantern-run')lantern.push(parts.length)
    }
    parts.push(part)
  }
  // Exactly one lantern-run fence means the client may auto-dispatch this step.
  return {role:'assistant',content,parts,automatic:lantern.length===1?lantern[0]:undefined}
}
export function commandResultMessage(task:Recipe,result:TaskResult){
  return [
    `Command result (status=${result.status}):`,
    `$ ${task.code}`,
    result.output?.trim() || '(no output)',
    '',
    'Continue the user goal. Use real values from this output. If another host command is needed, submit the next lantern-run block; otherwise give the final answer.'
  ].join('\n')
}

const software = [
  ['python','python'],['python3','python'],['pip','python'],['node','node'],['node.js','node'],
  ['nodejs','node'],['npm','node'],['docker','docker'],['宝塔','bt'],['宝塔面板','bt'],
  ['bt','bt'],['nginx','nginx'],['git','git'],['redis','redis']
]
const downloadScript=(url:string,dest:string)=>`set -eu
url=${JSON.stringify(url)}
dest=${JSON.stringify(dest)}
mkdir -p "$(dirname -- "$dest")"
if command -v curl >/dev/null; then
  curl --proto '=https' --proto-redir '=https' -fL --retry 3 --connect-timeout 20 -o "$dest" "$url"
elif command -v wget >/dev/null; then
  wget --https-only -O "$dest" "$url"
else
  echo '需要 curl 或 wget'; exit 1
fi
ls -lh -- "$dest"
file -- "$dest" 2>/dev/null || true`
const buildEnvScript=`set -eu
if command -v apt-get >/dev/null; then
  apt-get update
  apt-get install -y build-essential curl wget git ca-certificates pkg-config
elif command -v dnf >/dev/null; then
  dnf groupinstall -y "Development Tools" || dnf install -y @development-tools
  dnf install -y curl wget git ca-certificates pkgconf-pkg-config
elif command -v yum >/dev/null; then
  yum groupinstall -y "Development Tools"
  yum install -y curl wget git ca-certificates
else
  echo '需要 APT、DNF 或 YUM 包管理器'; exit 1
fi
gcc --version | head -n1
git --version
curl --version | head -n1`
export function offline(text:string,stats?:Stats):Reply {
  // Only explicit single requests can start local actions. Logs, questions and
  // loose keyword matches can still produce suggestions, never automatic jobs.
  const request=text.trim().replace(/^(?:请)?(?:帮我|给我|为我)?\s*/,'').replace(/[！!。]$/,'').trim().toLowerCase()
  const install=request.match(/^(?:安装|部署)\s*(\S+)$/)
  const direct=software.find(([name])=>name===install?.[1])?.[1]
  const power=/^重启(?:主机|服务器|系统)$/.test(request)?'reboot':request==='关机'?'poweroff':undefined
  const fetch=request.match(/^(?:下载|拉取|获取)\s+(\S+)(?:\s+(?:到|至|保存到)\s+(\S+))?$/)
  if(fetch&&/^https?:\/\//i.test(fetch[1])){
    const raw=text.trim().replace(/^(?:请)?(?:帮我|给我|为我)?\s*/i,'').replace(/[！!。]$/,'').trim()
    const kept=raw.match(/^(?:下载|拉取|获取)\s+(\S+)(?:\s+(?:到|至|保存到)\s+(\S+))?$/i)
    const url=kept?.[1]||fetch[1]
    const name=url.replace(/[?#].*$/,'').split('/').filter(Boolean).pop()||'download.bin'
    const dest=kept?.[2]||fetch[2]||('./'+name)
    const code=downloadScript(url,dest)
    return modelReply('将通过 HTTPS 下载网络文件，并校验落盘结果。\n```lantern-run\n'+code+'\n```')
  }
  if(/^(?:安装|搭建)(?:基础|开发|编译)?环境$/.test(request)||request==='安装编译工具'||request==='安装构建工具'){
    return modelReply('安装常用编译与拉取工具（gcc、make、git、curl 等），便于后续下载源码和搭建环境。\n```lantern-run\n'+buildEnvScript+'\n```')
  }
  if(power||/安装|换源|切换|部署|配置/.test(text)){
    const id=power||direct||(/换源|软件源|镜像源/.test(text)?'mirror':software.find(([name])=>request.includes(name))?.[1])
    const task=recipes.find(r=>r.id===id)
    if(!task)return modelReply('请说明要安装的软件或环境，例如“帮我安装 Docker”、“安装开发环境”，或“下载 https://example.com/app.tar.gz”。接入模型后可按你的目标分步拉取文件、装包和配置。')
    return {role:'assistant',content:task.detail,parts:[{text:task.detail},{text:'',task}],automatic:power||direct?1:undefined}
  }
  function check(description:string,code:string,explicit:RegExp) {
    const tag=explicit.test(request)?'lantern-run':'bash'
    return modelReply(description+'\n```'+tag+'\n'+code+'\n```')
  }
  if(/permission denied|权限不足|拒绝访问|检查权限/i.test(text))return check('核对当前用户、用户组和目录权限。','id && pwd && ls -la',/^检查权限$/)
  if(/address already in use|端口|connection refused|econnrefused/i.test(text))return check('检查监听端口和占用进程。','ss -lntup',/^(排查|检查|查看|查询)(监听)?端口(占用|状态)?$/)
  if(/no space left|磁盘|空间/i.test(text))return check('检查文件系统空间与 inode 使用率，定位已满的挂载点。','df -h && df -i',/^(排查|检查|查看|查询)磁盘(空间|占用|使用情况)?$/)
  if(/^(检查|查看|查询)内存(占用|使用情况)?$/.test(request))return check('查看内存和交换空间使用情况。','free -h',/.*/)
  if(/cpu|内存|负载|oom|性能/i.test(text))return check('检查资源消耗和高负载进程。','uptime && free -h && ps aux --sort=-%cpu | head',/^(检查|查看|排查)(cpu|负载|性能)(占用)?$/)
  if(/健康|状态|检查|分析/.test(text)&&stats)return check('当前采样的 CPU 使用率为 '+stats.cpu.toFixed(1)+'%，内存占用 '+stats.memory.toFixed(1)+'%，根分区已使用 '+stats.disk.toFixed(1)+'%。可继续检查异常服务与最近错误。','systemctl --failed --no-pager\njournalctl -p err -n 20 --no-pager',/^检查(系统|主机)(健康|状态)$/)
  return modelReply('本地规则支持软件安装、开发环境、网络文件下载，以及端口、权限、磁盘和负载排查。也可以在设置中接入模型，让助手分步拉取文件、安装依赖并配置环境。\n```bash\njournalctl -p err -n 30 --no-pager\n```')
}
