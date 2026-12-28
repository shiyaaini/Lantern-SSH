set -eu
. /etc/os-release
mirror='@mirror@'
major=${VERSION_ID%%.*}
case "$ID:$major" in
  centos:9|centos:10)
    version="$major-stream"
    repo=centos-stream
    official=https://mirror.stream.centos.org ;;
  rocky:8|rocky:9|rocky:10)
    version="$major"
    repo=rocky
    official=https://dl.rockylinux.org/pub/rocky ;;
  almalinux:8|almalinux:9|almalinux:10)
    version="$major"
    repo=almalinux
    official=https://repo.almalinux.org/almalinux ;;
  *) echo '不支持此发行版的仓库布局，未修改任何文件'; exit 1 ;;
esac
command -v dnf >/dev/null || { echo '需要 DNF'; exit 1; }
if [ "$mirror" = default ]; then dest="$official/$version"; else dest="https://$mirror/$repo/$version"; fi
dir=/etc/yum.repos.d
backup=$(mktemp -d /var/tmp/lantern-dnf.XXXXXXXX)
echo "备份目录 $backup"
restore() {
  for f in "$backup"/*.repo; do
    [ -f "$f" ] && cp -p "$f" "$dir/"
  done
  echo '已恢复原仓库配置'
}
trap restore EXIT
trap 'exit 1' HUP INT TERM
changed=0
for f in "$dir"/*.repo; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue
  case "$ID:$(basename "$f")" in
    centos:centos.repo|rocky:rocky*.repo|rocky:Rocky-*.repo|almalinux:almalinux*.repo) ;;
    *) continue ;;
  esac
  awk -v dest="$dest" '
    /^\[/ {
      name=tolower($0)
      sub(/\].*/, "", name)
      sub(/^\[/, "", name)
      path=(name=="baseos" ? "BaseOS" : (name=="appstream" ? "AppStream" : ""))
      print
      if(path!="")print "baseurl=" dest "/" path "/$basearch/os/"
      next
    }
    path!="" && /^[[:space:]]*(baseurl|mirrorlist|metalink)[[:space:]]*=/ {next}
    {print}
  ' "$f" > "$backup/next"
  if ! cmp -s "$backup/next" "$f"; then
    cp -p "$f" "$backup/"
    cat "$backup/next" > "$f"
    changed=1
  fi
done
if [ "$changed" = 0 ]; then echo '未找到匹配的仓库，或已经使用指定源'; exit 1; fi
dnf --refresh --disablerepo='*' --enablerepo=baseos,appstream --setopt=baseos.skip_if_unavailable=False --setopt=appstream.skip_if_unavailable=False makecache
trap - EXIT
echo "已更新 BaseOS 和 AppStream 至 $dest"
