set -eu
. /etc/os-release
case "$ID" in
  ubuntu) site='([a-z0-9-]+\.)?archive\.ubuntu\.com'; repo=ubuntu
    case "$(dpkg --print-architecture)" in
      amd64|i386) original=http://archive.ubuntu.com/ubuntu ;;
      *) repo=ubuntu-ports; site='(ports)\.ubuntu\.com'; original=http://ports.ubuntu.com/ubuntu-ports ;;
    esac ;;
  debian) site='deb\.debian\.org|ftp(\.[a-z]+)?\.debian\.org'; repo=debian
    original=https://deb.debian.org/debian ;;
  *) echo '仅支持 Ubuntu / Debian 的 APT 源'; exit 1 ;;
esac
mirror='@mirror@'
if [ "$mirror" = default ]; then dest=$original; else dest="https://$mirror/$repo"; fi
backup=$(mktemp -d /var/backups/lantern-apt.XXXXXXXX)
echo "备份目录 $backup"
restore() {
  for f in "$backup"/*; do
    [ -f "$f" ] || continue
    case "$(basename "$f")" in
      sources.list) cp -p "$f" /etc/apt/sources.list ;;
      *.sources) cp -p "$f" /etc/apt/sources.list.d/ ;;
    esac
  done
  echo '已恢复软件源配置'
}
trap restore EXIT
trap 'exit 1' HUP INT TERM
changed=0
for f in /etc/apt/sources.list "/etc/apt/sources.list.d/$ID.sources"; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue
  cp -p "$f" "$backup/"
  sed -E -i "/^[[:space:]]*(deb(-src)?[[:space:]]|URIs:)/s#https?://($site|mirrors\.tuna\.tsinghua\.edu\.cn|mirrors\.aliyun\.com|mirrors\.ustc\.edu\.cn)/$repo/?([[:space:]]|$)#$dest\3#g" "$f"
  if ! cmp -s "$f" "$backup/$(basename "$f")"; then changed=1; fi
done
if [ "$changed" = 0 ]; then
  echo '没有可替换的源。当前可能已使用此镜像，或配置了自定义地址。'
  exit 1
fi
apt-get -o APT::Update::Error-Mode=any update
trap - EXIT
echo "已切换到 $dest"
