const {section}=require('./system.cjs')
const {isIP}=require('node:net')

const portsProbe=String.raw`export LC_ALL=C PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
echo '@@SOCKETS'
if command -v ss >/dev/null; then
  ss -H -lntup 2>/dev/null || ss -lntup 2>/dev/null || echo 'UNAVAILABLE'
elif command -v netstat >/dev/null; then
  netstat -lnutp 2>/dev/null || echo 'UNAVAILABLE'
else echo 'UNAVAILABLE'; fi
echo '@@FIREWALL'
echo "UIDNUM=$(id -u)"
if command -v firewall-cmd >/dev/null && { systemctl is-active --quiet firewalld 2>/dev/null || firewall-cmd --state 2>/dev/null | grep -qx running; }; then
  echo 'TOOL=firewalld'
  if zone=$(firewall-cmd --get-default-zone 2>/dev/null); then
    echo "DEFAULT=$zone"
    for z in $( { echo "$zone"; firewall-cmd --get-active-zones | awk '/^[a-zA-Z0-9_-]/{print $1}'; } | sort -u); do
      echo "ZONE=$z"
      entries=$(firewall-cmd --zone="$z" --list-ports) || { echo RESTRICTED; break; }
      echo "PORTS=$entries"
      echo "SVC=$(firewall-cmd --zone="$z" --list-services)"
      firewall-cmd --zone="$z" --list-rich-rules | sed 's/^/RICH=/'
    done
  else echo RESTRICTED; fi
elif command -v ufw >/dev/null; then
  echo 'TOOL=ufw'
  if result=$(ufw status 2>/dev/null); then
    echo "$result"
    if echo "$result" | grep -q '^Status: inactive'; then ufw show added; fi
  else echo RESTRICTED; fi
elif command -v firewall-cmd >/dev/null; then echo 'TOOL=firewalld-off'
else echo 'TOOL=none'; fi
echo '@@END'`

function parsePorts(raw, connectionPort=22) {
  const text=raw.replace(/\r/g,'')
  if(!text.includes('@@END')||!text.includes('@@SOCKETS'))throw Error('无法读取主机的网络配置')
  const sockets=section(text,'SOCKETS')
  const fw=section(text,'FIREWALL')
  const sshPorts=new Set([22,connectionPort])
  const remote=Number(text.match(/^SSH_PORT=(\d+)$/m)?.[1])
  const peer=text.match(/^SSH_PEER=([\da-fA-F:.]+)$/m)?.[1]
  if(remote)sshPorts.add(remote)
  const listeners=[]
  for(const line of sockets.split('\n')){
    const fields=line.trim().split(/\s+/)
    const protocol=fields[0].match(/^(tcp|udp)6?$/)?.[1]
    if(!protocol)continue
    const legacy=/^\d+$/.test(fields[1])
    const addr=fields[legacy?3:4]?.match(/^(.*):(\d+)$/)
    if(!addr)continue
    const port=Number(addr[2])
    const processes=Array.from(line.matchAll(/\("([^"]+)",pid=(\d+)/g),m=>m[1]+' · '+m[2])
    const fallback=line.match(/\s(\d+)\/(\S+)/)
    if(fallback)processes.push(fallback[2]+' · '+fallback[1])
    if(protocol==='tcp' && processes.some(p=>p.startsWith('sshd')))sshPorts.add(port)
    listeners.push({port,protocol,address:addr[1],process:[...new Set(processes)].join(', ')})
  }
  const tool=fw.match(/^TOOL=(.*)$/m)?.[1]
  const manager=tool==='firewalld-off'?'firewalld':tool||'none'
  const state=fw.includes('RESTRICTED')?'restricted':tool==='firewalld-off'||fw.includes('Status: inactive')?'inactive':
    tool==='firewalld'||fw.includes('Status: active')?'active':'unknown'
  const rules=[],zones=[],extra=[]
  let zone=''
  const add=(port,protocol,operation,scope='')=>{
    if(!/^\d+$/.test(port)||!Number(port)||Number(port)>65535)return
    rules.push({port:Number(port),protocol,operation,scope,zone})
  }
  for(const line of fw.split('\n')){
    if(line.startsWith('ZONE=')){
      zone=line.slice(5)
      zones.push({name:zone,services:[]})
    }else if(line.startsWith('PORTS=')){
      for(const pair of line.slice(6).trim().split(/\s+/)){
        const m=pair.match(/^(\d+)\/(tcp|udp)$/)
        if(m)add(m[1],m[2],'allow')
        else if(pair)extra.push(zone+' · '+pair)
      }
    }else if(line.startsWith('SVC=')&&zones.length){
      zones.at(-1).services=line.slice(4).trim().split(/\s+/).filter(Boolean)
    }else if(line.startsWith('RICH=')){
      const m=line.match(/^RICH=rule port port="(\d+)" protocol="(tcp|udp)" reject$/)
      if(m)add(m[1],m[2],'deny')
      else extra.push(zone+' · '+line.slice(5))
    }else if(manager==='ufw'){
      const m=line.match(/^(\d+)(?:\/(tcp|udp))?(?:\s+\(v6\))?\s+(ALLOW|DENY|REJECT|LIMIT)\s+IN\s+(.+)$/)
      const staged=line.match(/^ufw (allow|deny|reject) (\d+)(?:\/(tcp|udp))?(?:\s|$)/)
      if(m) {
        const source=m[4].split('#')[0].trim()
        const scope=/^Anywhere(?: \(v6\))?$/.test(source)?'':source
        add(m[1],m[2]||'both',m[3].toLowerCase(),scope)
      }else if(staged)add(staged[2],staged[3]||'both',staged[1])
      else if(/\b(ALLOW|DENY|REJECT|LIMIT)\b|^ufw /.test(line))extra.push(line)
    }
  }
  return {manager,state,root:/^LOGIN_UID=0$/m.test(text),elevated:fw.includes('UIDNUM=0'),sshPorts:[...sshPorts],
    listeners,socketError:sockets.includes('UNAVAILABLE'),rules,zones,peer,remote,
    defaultZone:fw.match(/^DEFAULT=(.+)$/m)?.[1]||'',extra,updated:Date.now()}
}

// Expose only structured parameters to the renderer. Never interpolate an address, process name or raw rule.
function planRule(report, change) {
  if(!report)throw Error('请先刷新端口状态')
  const {port,protocol,operation,zone}=change
  if(operation==='enable'){
    if(report.manager!=='ufw'||report.state!=='inactive'||!isIP(report.peer)||!Number.isInteger(report.remote)||report.remote<1||report.remote>65535)
      throw Error('无法核实当前 SSH 来源和端口，已取消启用')
    return [
      'ufw status | grep -qx "Status: inactive" || { echo "防火墙状态已变化，请刷新"; exit 1; }',
      'ufw insert 1 allow from '+report.peer+' to any port '+report.remote+' proto tcp',
      'ufw --force enable',
      'ufw status | grep -qx "Status: active"'
    ].join('\n')
  }
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('端口范围为 1–65535')
  if(!['tcp','udp'].includes(protocol)||!['allow','deny'].includes(operation))throw Error('无效的端口规则')
  if(protocol==='tcp'&&report.sshPorts.includes(port))throw Error('SSH 管理端口受保护')
  const allow=operation==='allow'
  const pair=port+'/'+protocol
  if(report.manager==='ufw'){
    if(!['active','inactive'].includes(report.state))throw Error('请先使用管理员权限读取 UFW 规则')
    const active=report.state==='active'
    const verb=active?'active':'inactive'
    return [
      'ufw status | grep -qx "Status: '+verb+'" || { echo "防火墙状态已变化，请刷新"; exit 1; }',
      'ufw '+operation+' '+pair,
      active?'ufw status':'ufw show added'
    ].join('\n')
  }
  if(report.manager!=='firewalld'||report.state!=='active')throw Error('未找到已运行且可管理的防火墙')
  if(!/^[a-zA-Z0-9_-]{1,32}$/.test(zone)||!report.zones.some(z=>z.name===zone))throw Error('防火墙区域无效')
  const rule="'rule port port=\""+port+"\" protocol=\""+protocol+"\" reject'"
  const lines=['firewall-cmd --state | grep -qx running']
  for(const flag of ['',' --permanent']){
    const base='firewall-cmd'+flag+' --zone='+zone+' --'
    const remove=what=>'if '+base+'query-'+what+' >/dev/null; then '+base+'remove-'+what+'; fi'
    if(allow)lines.push(base+'add-port='+pair,remove('rich-rule='+rule),base+'query-port='+pair)
    else lines.push(base+'add-rich-rule='+rule,remove('port='+pair),base+'query-rich-rule='+rule)
  }
  return lines.join('\n')
}

module.exports={portsProbe,parsePorts,planRule}

