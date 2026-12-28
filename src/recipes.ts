import mirrorScript from './mirror.sh?raw'
import rpmMirror from './rpm-mirror.sh?raw'
export const mirrors = {
  'mirrors.tuna.tsinghua.edu.cn':'清华大学',
  'mirrors.aliyun.com':'阿里云',
  'mirrors.ustc.edu.cn':'中国科学技术大学',
  'default':'发行版官方源'
}
export type Snippet = {name:string; code:string; hint?:string}
export type SnippetGroup = {id:string; label:string; items:Snippet[]}
const ask=(prompt:string,v:string)=>`read -r -p ${JSON.stringify(prompt+': ')} ${v}`
export const snippetGroups:SnippetGroup[]=[
  {id:'sys',label:'系统',items:[
    {name:'检查系统版本',code:'cat /etc/os-release && uname -r'},
    {name:'查看磁盘占用',code:'df -h'},
    {name:'查看内存使用',code:'free -h'},
    {name:'定位高负载进程',code:'ps aux --sort=-%cpu | head -n 12'},
    {name:'查看最近的系统错误',code:'journalctl -p err -n 50 --no-pager'},
    {name:'查看失败的服务',code:'systemctl --failed --no-pager'},
    {name:'系统负载与运行时间',code:'uptime'},
  ]},
  {id:'docker',label:'Docker',items:[
    {name:'查看运行中的容器',code:'docker ps'},
    {name:'查看全部容器',code:'docker ps -a'},
    {name:'进入容器',code:`${ask('容器名','c')} && (docker exec -it "$c" bash || docker exec -it "$c" sh)`,hint:'发送后在终端输入容器名'},
    {name:'查看容器日志',code:`${ask('容器名','c')} && docker logs -f --tail 200 "$c"`,hint:'发送后输入容器名，Ctrl+C 停止跟踪'},
    {name:'启动容器',code:`${ask('容器名','c')} && docker start "$c"`},
    {name:'停止容器',code:`${ask('容器名','c')} && docker stop "$c"`},
    {name:'重启容器',code:`${ask('容器名','c')} && docker restart "$c"`},
    {name:'删除容器',code:`${ask('容器名','c')} && docker rm -f "$c"`,hint:'会强制删除正在运行的容器'},
    {name:'查看镜像',code:'docker images'},
    {name:'删除镜像',code:`${ask('镜像名或 ID','i')} && docker rmi "$i"`},
    {name:'主机文件复制到容器',code:`${ask('主机路径','h')} && ${ask('容器名','c')} && ${ask('容器内路径','p')} && docker cp "$h" "$c:$p"`,hint:'例如 /tmp/app.jar → 容器 /app/app.jar'},
    {name:'容器文件复制到主机',code:`${ask('容器名','c')} && ${ask('容器内路径','p')} && ${ask('主机路径','h')} && docker cp "$c:$p" "$h"`},
    {name:'查看容器资源占用',code:'docker stats'},
    {name:'查看容器详情',code:`${ask('容器名','c')} && docker inspect "$c"`},
    {name:'查看端口映射',code:`${ask('容器名','c')} && docker port "$c"`},
    {name:'Compose 后台启动',code:'docker compose up -d'},
    {name:'Compose 停止',code:'docker compose down'},
    {name:'清理无用数据',code:'docker system df && docker system prune'},
  ]},
  {id:'net',label:'网络',items:[
    {name:'查看监听端口',code:'ss -lntup'},
    {name:'查看网卡地址',code:'ip -br addr'},
    {name:'查看路由',code:'ip route'},
    {name:'测试连通性',code:`${ask('主机或 IP','h')} && ping -c 4 "$h"`},
  ]},
  {id:'file',label:'文件',items:[
    {name:'当前目录详情',code:'ls -lah'},
    {name:'各目录占用',code:'du -h --max-depth=1 | sort -h'},
    {name:'查找文件名',code:`${ask('文件名或通配','n')} && find . -iname "$n"`,hint:'例如 *.log 或 config.yaml'},
    {name:'查找大文件',code:'find . -type f -size +100M -printf "%s %p\\n" | sort -nr | head'},
    {name:'复制文件或目录',code:`${ask('源路径','s')} && ${ask('目标路径','d')} && cp -a "$s" "$d"`,hint:'目录会连同内容一起复制'},
    {name:'移动或重命名',code:`${ask('源路径','s')} && ${ask('目标路径','d')} && mv -i "$s" "$d"`,hint:'目标已存在时会询问是否覆盖'},
    {name:'新建目录',code:`${ask('目录路径','d')} && mkdir -p "$d"`},
    {name:'删除文件',code:`${ask('文件路径','f')} && rm -i "$f"`},
    {name:'删除目录',code:`${ask('目录路径','d')} && rm -ri "$d"`,hint:'会逐项确认，含目录内文件'},
    {name:'查看文件开头',code:`${ask('文件路径','f')} && head -n 50 "$f"`},
    {name:'跟踪日志',code:`${ask('文件路径','f')} && tail -n 100 -f "$f"`,hint:'Ctrl+C 停止跟踪'},
    {name:'打包 tar.gz',code:`${ask('要打包的路径','s')} && ${ask('生成的包路径','d')} && tar -czvf "$d" "$s"`,hint:'例如 ./app → /tmp/app.tar.gz'},
    {name:'解压 tar.gz',code:`${ask('压缩包路径','a')} && ${ask('解压到目录','d')} && mkdir -p "$d" && tar -xzvf "$a" -C "$d"`},
    {name:'解压 tar.bz2',code:`${ask('压缩包路径','a')} && ${ask('解压到目录','d')} && mkdir -p "$d" && tar -xjvf "$a" -C "$d"`},
    {name:'解压 tar.xz',code:`${ask('压缩包路径','a')} && ${ask('解压到目录','d')} && mkdir -p "$d" && tar -xJvf "$a" -C "$d"`},
    {name:'查看压缩包内容',code:`${ask('压缩包路径','a')} && tar -tvf "$a" | head`},
    {name:'压缩为 zip',code:`${ask('要打包的路径','s')} && ${ask('生成的 zip 路径','d')} && zip -r "$d" "$s"`},
    {name:'解压 zip',code:`${ask('zip 路径','a')} && ${ask('解压到目录','d')} && mkdir -p "$d" && unzip -o "$a" -d "$d"`},
    {name:'解压 gz 单文件',code:`${ask('.gz 文件路径','f')} && gunzip -k "$f"`,hint:'保留原 .gz，旁边生成未压缩文件'},
    {name:'同步目录',code:`${ask('源目录','s')} && ${ask('目标目录','d')} && rsync -avh --progress "$s"/ "$d"/`},
    {name:'修改权限',code:`${ask('权限如 755','m')} && ${ask('路径','p')} && chmod "$m" "$p"`},
    {name:'修改所有者',code:`${ask('用户:组','o')} && ${ask('路径','p')} && chown "$o" "$p"`},
  ]},
]
export const snippets = snippetGroups.flatMap(g=>g.items.map(i=>[i.name,i.code] as [string,string]))
export type Recipe = { id:string; title:string; detail:string; code:string; privileged?:boolean }
const packages = (apt:string, dnf:string, verify:string) => `set -eu
if command -v apt-get >/dev/null; then
  apt-get update
  apt-get install -y ${apt}
elif command -v dnf >/dev/null; then
  dnf install -y ${dnf}
elif command -v yum >/dev/null; then
  yum install -y ${dnf}
else
  echo '需要 APT、DNF 或 YUM 包管理器'; exit 1
fi
${verify}`
export const recipes: Recipe[] = [
  {id:'mirror', title:'切换软件源', detail:'替换 Ubuntu / Debian 常见的 APT 主仓库，保留独立安全源。原配置备份至 /var/backups，刷新失败时回滚。', code:mirrorScript},
  {id:'python', title:'安装 Python', detail:'从系统软件源安装 Python 3 和 pip。使用 APT 时同时安装 venv 模块。', code:packages('python3 python3-pip python3-venv','python3 python3-pip','python3 --version\npython3 -m pip --version')},
  {id:'node', title:'安装 Node.js', detail:'安装发行版仓库提供的 Node.js 和 npm，具体版本取决于系统软件源。', code:packages('nodejs npm','nodejs npm','node -v && npm -v')},
  {id:'docker', title:'安装 Docker', detail:'在 Ubuntu / Debian 使用 docker.io，在 CentOS Stream 使用 Docker 官方仓库。启动服务并设置开机自启，已有容器环境请先检查冲突。', code:`set -eu
. /etc/os-release
case "$ID" in
  ubuntu|debian)
    apt-get update
    apt-get install -y docker.io ;;
  centos)
    case "$VERSION_ID" in
      9|10) ;;
      *) echo '需要 CentOS Stream 9 或 10'; exit 1 ;;
    esac
    dnf -y install dnf-plugins-core
    dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
    dnf install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin ;;
  *) echo '仅支持 Ubuntu / Debian / CentOS Stream'; exit 1 ;;
esac
systemctl enable --now docker
docker --version
systemctl is-active docker`},
  {id:'bt', title:'安装宝塔面板', detail:'仅适用于全新、无网站服务的服务器。将下载并以 root 运行宝塔官方脚本，按终端提示确认。请妥善保存生成的管理凭据。', code:`set -eu
if [ -e /www/server/panel ]; then echo '已检测到宝塔面板'; exit 1; fi
dir=$(mktemp -d)
cd "$dir"
url=https://download.bt.cn/install/install_panel.sh
if command -v curl >/dev/null; then
  curl --proto '=https' -fsSL "$url" -o install_panel.sh
else
  wget --https-only -O install_panel.sh "$url"
fi
bash install_panel.sh docscenter`},
  {id:'nginx', title:'安装 Nginx', detail:'安装系统仓库中的 Nginx。安装过程可能自动启动服务，请先检查 80 端口。', code:packages('nginx','nginx','nginx -v')},
  {id:'git', title:'安装 Git', detail:'使用系统包管理器安装 Git。',code:packages('git','git','git --version')},
  {id:'redis', title:'安装 Redis', detail:'使用系统包管理器安装 Redis。安装后请检查服务监听地址和访问权限。',code:packages('redis-server','redis','redis-server --version')},
  {id:'reboot', title:'重启主机', detail:'将立即重启这台远程主机。当前 SSH 会话会断开，未保存的工作会丢失。请确认没有正在进行的重要任务。', code:`set -eu
systemctl reboot 2>/dev/null || reboot`},
  {id:'poweroff', title:'关机', detail:'将立即关闭这台远程主机。当前 SSH 会话会断开，未保存的工作会丢失。关机后需在机房或云控制台重新开机。', code:`set -eu
systemctl poweroff 2>/dev/null || poweroff`},
  {id:'gpu-reboot', title:'清显存重启', detail:'先用 gpu-free 释放显存，再重启主机。支持 NVIDIA（nvidia-smi）与 AMD（ROCm / /dev/kfd、render 节点）。若未安装 gpu-free，请先复制下方安装命令到终端执行；离线环境请改用「重启主机」。', code:`set -eu
if ! command -v gpu-free >/dev/null; then
  echo '未找到 gpu-free。请先安装后再执行，或改用「重启主机」。'
  exit 1
fi
gpu-free
systemctl reboot 2>/dev/null || reboot`},
  {id:'gpu-poweroff', title:'清显存关机', detail:'先用 gpu-free 释放显存，再关机。支持 NVIDIA（nvidia-smi）与 AMD（ROCm / /dev/kfd、render 节点）。若未安装 gpu-free，请先复制下方安装命令到终端执行；离线环境请改用「关机」。关机后需在机房或云控制台重新开机。', code:`set -eu
if ! command -v gpu-free >/dev/null; then
  echo '未找到 gpu-free。请先安装后再执行，或改用「关机」。'
  exit 1
fi
gpu-free
systemctl poweroff 2>/dev/null || poweroff`},
]
/** 通用 gpu-free：结束占用 NVIDIA / AMD 显存的计算进程，写入 /usr/local/bin */
export const gpuFreeInstall = `sudo tee /usr/local/bin/gpu-free >/dev/null <<'EOF'
#!/bin/bash
set -euo pipefail
collect() {
  local pid
  if command -v nvidia-smi >/dev/null; then
    while read -r pid; do
      [ -n "$pid" ] && echo "$pid"
    done < <(nvidia-smi --query-compute-apps=pid --format=csv,noheader,nounits 2>/dev/null | tr -d ' ' | awk 'NF && $1+0==$1')
  fi
  if command -v rocm-smi >/dev/null; then
    while read -r pid; do
      [ -n "$pid" ] && echo "$pid"
    done < <(rocm-smi --showpids 2>/dev/null | awk '/^[0-9]+/{print $1}')
  fi
  if command -v amd-smi >/dev/null; then
    while read -r pid; do
      [ -n "$pid" ] && echo "$pid"
    done < <(amd-smi process 2>/dev/null | awk '/^[0-9]+/{print $1}')
  fi
  for node in /dev/kfd /dev/dri/renderD*; do
    [ -e "$node" ] || continue
    if command -v fuser >/dev/null; then
      fuser "$node" 2>/dev/null | tr ' ' '\\n'
    elif command -v lsof >/dev/null; then
      lsof -t "$node" 2>/dev/null
    fi
  done
}
mapfile -t pids < <(collect | awk 'NF && $1+0==$1 && $1>1' | sort -u)
has_nvidia=0; command -v nvidia-smi >/dev/null && has_nvidia=1
has_amd=0
if [ -e /dev/kfd ] || command -v rocm-smi >/dev/null || command -v amd-smi >/dev/null; then has_amd=1; fi
shopt -s nullglob
for _ in /dev/dri/renderD*; do has_amd=1; break; done
if [ "$has_nvidia" -eq 0 ] && [ "$has_amd" -eq 0 ]; then
  echo '未检测到 NVIDIA 或 AMD GPU 工具/设备，无法释放显存'
  exit 1
fi
if [ "\${#pids[@]}" -eq 0 ]; then
  echo '没有占用 GPU 的计算进程'
  exit 0
fi
echo "结束占用显存的进程: \${pids[*]}"
kill -TERM "\${pids[@]}" 2>/dev/null || true
sleep 1
alive=()
for pid in "\${pids[@]}"; do
  kill -0 "$pid" 2>/dev/null && alive+=("$pid")
done
if [ "\${#alive[@]}" -gt 0 ]; then
  echo "强制结束: \${alive[*]}"
  kill -KILL "\${alive[@]}" 2>/dev/null || true
fi
if [ "$has_nvidia" -eq 1 ]; then
  nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader 2>/dev/null || true
fi
if [ "$has_amd" -eq 1 ]; then
  for mem in /sys/class/drm/card*/device/mem_info_vram_used; do
    [ -r "$mem" ] || continue
    total="\${mem%_used}_total"
    used=$(cat "$mem" 2>/dev/null || echo 0)
    all=$(cat "$total" 2>/dev/null || echo 0)
    echo "AMD VRAM $((used/1048576)) / $((all/1048576)) MiB"
  done
  command -v rocm-smi >/dev/null && rocm-smi --showmeminfo vram 2>/dev/null || true
fi
EOF
sudo chmod +x /usr/local/bin/gpu-free
command -v gpu-free && echo "已安装 gpu-free → $(command -v gpu-free)"`
const powerIds = new Set(['reboot','poweroff','gpu-reboot','gpu-poweroff'])
export const powerRecipes = recipes.filter(r => powerIds.has(r.id))
export const installRecipes = recipes.filter(r => !powerIds.has(r.id))
export function forSystem(recipe:Recipe,distro?:string):Recipe {
  if(recipe.id==='mirror' && ['centos','almalinux','rocky'].includes(distro||'')){
    return {...recipe,code:rpmMirror,detail:'切换 BaseOS 和 AppStream，保留原有签名校验设置。备份到 /var/tmp，DNF 刷新失败时恢复。支持 CentOS Stream 9/10、Rocky Linux 与 AlmaLinux 8–10。'}
  }
  return recipe
}
export function fullCommand(recipe:Recipe, mirror:string) {
  if (recipe.privileged === false) return recipe.code
  const script = recipe.id==='mirror' ? recipe.code.replace('@mirror@',Object.hasOwn(mirrors,mirror) ? mirror : 'default') : recipe.code
  return 'script=' + quote(script) + '\nif [ "$(id -u)" = 0 ]; then exec bash -c "$script"; else exec sudo bash -c "$script"; fi'
}
function quote(txt:string) { return "'" + txt.replaceAll("'", "'\\''") + "'" }

export function command(title:string,code:string, ai=false):Recipe {
  return {id:ai ? 'ai' : 'custom', title, code, privileged:false, detail: ai ?
    '这条命令不在只读清单内，可能修改主机或读取敏感信息。请逐行核对权限和目标路径。' : '在独立的 SSH 终端执行，起始目录为登录目录。'}
}

