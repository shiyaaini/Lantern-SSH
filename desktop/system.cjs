// The static inventory is collected once per session. Sampling never invokes sudo.
const inventory = String.raw`export LC_ALL=C PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
echo '@@SYSTEM'
if [ -r /etc/os-release ]; then . /etc/os-release; fi
printf 'DIST=%s\nRELEASE=%s\n' "$ID" "$VERSION_ID"
printf 'ARCH='; uname -m
printf 'CPU='
awk -F ': *' '/^(model name|Hardware|Processor)[[:space:]]*:/{print $2;exit}' /proc/cpuinfo
printf 'CORES='
lscpu -p=socket,core 2>/dev/null | grep -v '^#' | sort -u | wc -l
for tool in apt-get dnf yum zypper apk; do
  if command -v "$tool" >/dev/null; then echo "PKG=$tool"; break; fi
done
echo '@@VIDEO'
if command -v lspci >/dev/null; then
  lspci -D | grep -Ei 'VGA compatible controller|3D controller|Display controller'
fi
echo '@@MEMORY'
if [ -r /run/udev/data/+dmi:id ]; then
  sed -n -E 's/^E:(MEMORY_DEVICE_[0-9]+_(PRESENT|MANUFACTURER|PART_NUMBER|TYPE|SIZE|SPEED_MTS|CONFIGURED_SPEED_MTS|LOCATOR)=.*)/\1/p' /run/udev/data/+dmi:id
elif command -v udevadm >/dev/null; then
  udevadm info --query=property --path=/sys/devices/virtual/dmi/id 2>/dev/null | grep -E '^MEMORY_DEVICE_[0-9]+_(PRESENT|MANUFACTURER|PART_NUMBER|TYPE|SIZE|SPEED_MTS|CONFIGURED_SPEED_MTS|LOCATOR)='
fi
echo '@@DMI'
if [ "$(id -u)" = 0 ] && command -v dmidecode >/dev/null; then
  dmidecode -t 17 2>/dev/null | grep -E '^(Memory Device$|[[:space:]]+(Size|Type|Manufacturer|Part Number|Speed|Configured Memory Speed|Locator):)'
fi
echo '@@END'`

const probe = String.raw`export LC_ALL=C
if command -v nvidia-smi >/dev/null; then
  gpu=$(timeout 2 nvidia-smi --query-gpu=pci.bus_id,name,utilization.gpu,utilization.encoder,utilization.decoder,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null)
  [ -z "$gpu" ] && gpu=$(timeout 2 nvidia-smi --query-gpu=pci.bus_id,name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null)
  printf '%s\n' "$gpu" | sed '/./s/^/GPU=/'
  timeout 3 nvidia-smi dmon -c 2 -s u 2>/dev/null | awk '$1 ~ /^[0-9]+$/ {sm[$1]=$2; mem[$1]=$3; enc[$1]=$4; dec[$1]=$5} END{for (i in sm) print "DMON=" i "," sm[i] "," mem[i] "," enc[i] "," dec[i]}'
fi
for dev in /sys/class/drm/card[0-9]*/device; do
  [ -r "$dev/gpu_busy_percent" ] || continue
  printf 'AMD=%s,%s,%s,%s\n' "$(basename "$(readlink -f "$dev")")" "$(cat "$dev/gpu_busy_percent")" "$(cat "$dev/mem_info_vram_used" 2>/dev/null)" "$(cat "$dev/mem_info_vram_total" 2>/dev/null)"
done
printf 'PRIV=%s,%s,%s\n' "$(id -un)" "$(id -u)" "$(sudo -n true >/dev/null 2>&1 && echo 1 || echo 0)"
if [ -r /etc/os-release ]; then . /etc/os-release; fi
if [ -n "$PRETTY_NAME" ]; then echo "$PRETTY_NAME"; else uname -s; fi
uname -r
getconf _NPROCESSORS_ONLN || nproc
cut -d' ' -f1 /proc/uptime
head -1 /proc/stat
awk '/^MemTotal:/{t=$2}/^MemAvailable:/{a=$2}/^MemFree:|^Buffers:|^Cached:/{f+=$2}END{print t,(a==""?f:a)}' /proc/meminfo
df -Pk / | awk 'END{print $2,$3}'
awk 'NR>2 {sub(/:/," "); if ($1!="lo"){rx+=$2; tx+=$10}} END{printf "%.0f %.0f\n",rx,tx}' /proc/net/dev`

function section(text, key) {
  const marker = '@@' + key + '\n'
  const start = text.indexOf(marker)
  if (start === -1) return ''
  return text.slice(start + marker.length).split('\n@@')[0].trim()
}

const field = v => (!v || /^(unknown|not specified|none|0+|no module installed)$/i.test(v.trim())) ? '' : v.trim()
const bus = v => v.trim().toLowerCase().replace(/^0000([0-9a-f]{4}:)/,'$1')
const number = v => {
  if (v == null || v === '') return null
  const s = String(v).trim()
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

function parseHardware(raw) {
  const text = raw.replace(/\r/g,'')
  if (!text.includes('@@SYSTEM\n') || !text.includes('@@END')) throw Error('未获取到完整的硬件清单')
  const info = Object.fromEntries(section(text,'SYSTEM').split('\n').map(line=>line.split(/=(.*)/s)))
  const slots = new Map()
  for(const line of section(text,'MEMORY').split('\n')) {
    const m=line.match(/^MEMORY_DEVICE_(\d+)_([A-Z_]+)=(.*)$/)
    if(!m)continue
    if(!slots.has(m[1]))slots.set(m[1],{})
    slots.get(m[1])[m[2]]=field(m[3])
  }
  const memory = []
  for (const slot of slots.values()) {
    if (slot.PRESENT==='0' || (!slot.SIZE && !slot.PART_NUMBER && !slot.TYPE)) continue
    const speed=slot.CONFIGURED_SPEED_MTS || slot.SPEED_MTS
    memory.push({
      slot:slot.LOCATOR, type:slot.TYPE, model:slot.PART_NUMBER, brand:slot.MANUFACTURER,
      size:slot.SIZE ? Number(slot.SIZE)/1073741824+' GiB' : '', speed:speed ? speed+' MT/s' : ''
    })
  }
  const dimms=[]
  for(const block of section(text,'DMI').split(/^Memory Device$/m).slice(1)){
    const get=k=>field(block.match(new RegExp('^\\s*'+k+': (.+)$','m'))?.[1])
    const size=get('Size')
    if(!size)continue
    dimms.push({slot:get('Locator'),type:get('Type'),model:get('Part Number'),brand:get('Manufacturer'),
      size,speed:get('Configured Memory Speed')||get('Speed')})
  }
  const video=[]
  for (const line of section(text,'VIDEO').split('\n')) {
    const m=line.match(/^(\S+) (?:VGA compatible controller|3D controller|Display controller): (.+)$/i)
    if (m) video.push({id:bus(m[1]),name:m[2].replace(/ \(rev [a-f\d]+\)$/i,'')})
  }
  return { cpu:field(info.CPU), arch:info.ARCH, cores:Number(info.CORES)||null, distro:info.DIST,
    release:info.RELEASE, manager:info.PKG, memory:dimms.length?dimms:memory, video }
}
function peak(...values) {
  const nums=values.map(number).filter(v=>v!=null)
  return nums.length ? Math.max(0, ...nums) : null
}
function parseGPUs(raw) {
  const result=[]
  for(const line of raw.split(/\r?\n/)){
    if(line.startsWith('GPU=')){
      const fields=line.slice(4).split(/,\s*/)
      if(!fields[0]?.includes(':'))continue
      if(fields.length>=8){
        const [gpu,enc,dec,used,total,temp]=fields.slice(-6).map(number)
        result.push({id:bus(fields[0]),name:fields.slice(1,-6).join(', '),usage:peak(gpu,enc,dec),used,total,temp})
      }else if(fields.length>=6){
        const [usage,used,total,temp]=fields.slice(-4).map(number)
        result.push({id:bus(fields[0]),name:fields.slice(1,-4).join(', '),usage,used,total,temp})
      }
    }else if(line.startsWith('DMON=')){
      const [idx,sm,mem,enc,dec]=line.slice(5).split(',')
      const g=result[Number(idx)]
      if(g) g.usage=peak(g.usage,sm,enc,dec)
    }else if(line.startsWith('AMD=')){
      const [id,usage,used,total]=line.slice(4).split(',')
      const mib=v=>number(v)===null?null:Number(v)/1048576
      result.push({id:bus(id),usage:number(usage),used:mib(used),total:mib(total)})
    }
  }
  return result
}

module.exports={probe,inventory,parseHardware,parseGPUs,section}

