const processProbe = String.raw`export LC_ALL=C PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
echo '@@PROC'
ps -eo pid=,user=,%cpu=,%mem=,etime=,stat=,comm=,args= --sort=-%cpu 2>/dev/null | head -n 280 | awk '
{
  pid=$1; user=$2; cpu=$3; mem=$4; etime=$5; stat=$6; comm=$7
  $1=$2=$3=$4=$5=$6=$7=""
  sub(/^[[:space:]]+/,"")
  args=$0
  gsub(/\|/,"/",user); gsub(/\|/,"/",comm); gsub(/\|/,"/",args); gsub(/\|/,"/",etime); gsub(/\|/,"/",stat)
  print pid "|" user "|" cpu "|" mem "|" etime "|" stat "|" comm "|" args
}'
echo '@@END'
printf 'ROOT=%s\n' "$( [ "$(id -u)" = 0 ] && echo 1 || echo 0 )"
printf 'USER=%s\n' "$(id -un)"`

function section(text, key) {
  const marker = '@@' + key + '\n'
  const start = text.indexOf(marker)
  if (start === -1) return ''
  return text.slice(start + marker.length).split('\n@@')[0].trim()
}

function parseProcesses(raw) {
  const text = String(raw || '').replace(/\r/g, '')
  if (!text.includes('@@PROC\n') || !text.includes('@@END')) throw Error('未获取到完整的进程列表')
  const meta = Object.fromEntries(text.split('\n').filter(l => /^[A-Z]+=/.test(l)).map(l => l.split(/=(.*)/s)))
  const items = []
  for (const line of section(text, 'PROC').split('\n')) {
    if (!line.includes('|')) continue
    const [pid, user, cpu, mem, etime, stat, name, ...rest] = line.split('|')
    const id = Number(pid)
    if (!Number.isInteger(id) || id < 1) continue
    items.push({
      pid: id,
      user: user || '',
      cpu: Number(cpu) || 0,
      mem: Number(mem) || 0,
      etime: etime || '',
      stat: stat || '',
      name: name || '',
      args: rest.join('|') || name || ''
    })
  }
  return {
    items,
    root: meta.ROOT === '1',
    user: meta.USER || '',
    updated: Date.now()
  }
}

function planKill(pid, signal = 'TERM') {
  const id = Number(pid)
  if (!Number.isInteger(id) || id < 2) throw Error('不能结束该进程')
  if (!['TERM', 'KILL', 'HUP', 'INT'].includes(signal)) throw Error('无效的结束方式')
  return `set -eu
pid=${id}
signal=${signal}
if kill -0 "$pid" 2>/dev/null; then
  kill -s "$signal" "$pid"
  for i in 1 2 3 4 5; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.2
  done
  if [ "$signal" = TERM ] && kill -0 "$pid" 2>/dev/null; then
    kill -s KILL "$pid" 2>/dev/null || true
  fi
else
  echo "进程 $pid 已不存在"
fi
`
}

module.exports = { processProbe, parseProcesses, planKill }
