const fs=require('node:fs')
const path=require('node:path')
const zlib=require('node:zlib')
const {spawnSync}=require('node:child_process')
const pkg=require('../package.json')
const root=path.resolve(__dirname,'..')
process.chdir(root)
const binary=require('electron')
const out=path.join(root,'release','Lantern-SSH')
const app=path.join(out,'resources','app')
const assets=path.join(root,'build')

function icon(size) {
  function uint(n){const v=Buffer.alloc(4);v.writeUInt32BE(n);return v}
  function chunk(name,data){
    const b=Buffer.concat([Buffer.from(name),data])
    return Buffer.concat([uint(data.length),b,uint(zlib.crc32(b))])
  }
  const header=Buffer.concat([uint(size),uint(size),Buffer.from([8,6,0,0,0])])
  const buf=Buffer.alloc(size*(1+size*4))
  const segment=(x,y,dx,dy)=>{
    const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy)))
    return Math.hypot(x-t*dx,y-t*dy)
  }
  for(let i=0;i<size;i++)for(let j=0;j<size;j++){
    const x=(j+.5)*40/size,y=(i+.5)*40/size
    const round=Math.hypot(Math.max(0,Math.abs(x-20)-9),Math.max(0,Math.abs(y-20)-9))
    const ink=Math.min(segment(x-10,y-12,8.5,8),segment(x-10,y-28,8.5,-8),segment(x-21,y-27,9,0))
    const t=(x+y)/80
    const smooth=n=>Math.max(0,Math.min(1,.5+n*size/40))
    const a=smooth(1.85-ink)
    const color=[118-37*t,196-111*t,255-14*t].map(v=>v*(1-a)+255*a)
    buf.set([...color,255*smooth(11-round)],i*(size*4+1)+1+j*4)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(buf)),chunk('IEND',Buffer.alloc(0))])
}

const secretNames=new Set(['vault.json','vault.json.tmp','Local Storage','Session Storage','Cookies','Login Data'])
function isUserDataPath(file){
  const base=path.basename(file)
  if(secretNames.has(base))return true
  const parts=file.split(/[/\\]/).map(p=>p.toLowerCase())
  return parts.includes('local storage')||parts.includes('session storage')||parts.includes('indexeddb')
}
function assertCleanPackage(dir){
  const hits=[]
  const walk=current=>{
    for(const name of fs.readdirSync(current)){
      const file=path.join(current,name)
      if(isUserDataPath(file)){hits.push(path.relative(dir,file));continue}
      if(fs.statSync(file).isDirectory())walk(file)
    }
  }
  walk(dir)
  if(hits.length)throw Error('安装包中发现用户数据，已中止：\n'+hits.slice(0,20).join('\n'))
}

async function packageWindows(){
  if(process.platform!=='win32') throw Error('Windows build required')
  // 清空输出目录，避免残留 Local Storage / vault 等用户数据被打进包
  fs.rmSync(out,{recursive:true,force:true})
  fs.mkdirSync(app,{recursive:true})
  const skipUserData=src=>{
    const base=path.basename(src)
    if(['electron.exe','default_app.asar'].includes(base))return false
    return !isUserDataPath(src)
  }
  fs.cpSync(path.dirname(binary),out,{recursive:true,filter:skipUserData})
  const R=await import('resedit')
  const exe=R.NtExecutable.from(fs.readFileSync(binary),{ignoreCert:true})
  const res=R.NtExecutableResource.from(exe)
  const group=R.Resource.IconGroupEntry.fromEntries(res.entries)[0]
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,
    [16,24,32,48,64,128,256].map(n=>new R.Data.RawIconItem(icon(n),n,n,32)))
  const info=R.Resource.VersionInfo.fromEntries(res.entries)[0]
  const version=pkg.version.split('.').map(Number)
  info.setFileVersion(...version,0,1033)
  info.setProductVersion(...version,0,1033)
  info.setStringValues({lang:1033,codepage:1200},{
    FileDescription:pkg.productName,ProductName:pkg.productName,CompanyName:pkg.productName,
    OriginalFilename:pkg.productName+'.exe',InternalName:pkg.name,LegalCopyright:'Lantern SSH'
  })
  info.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  fs.writeFileSync(path.join(out,pkg.productName+'.exe'),Buffer.from(exe.generate()))
  const {name,productName,main,version:v}=pkg
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name,productName,main,version:v}))
  // 只拷贝前端构建产物与桌面主进程，绝不拷贝 AppData / vault / 主机列表
  for(const dir of ['dist','desktop'])fs.cpSync(dir,path.join(app,dir),{recursive:true,filter:skipUserData})
  function copyDeps(deps){
    for(const dep of Object.keys(deps||{})){
      const src=path.resolve('node_modules',dep)
      fs.cpSync(src,path.join(app,'node_modules',dep),{recursive:true,filter:file=>{
        if(['test','tests','examples','.github','build'].includes(path.basename(file)))return false
        return !isUserDataPath(file)
      }})
      copyDeps(require(path.join(src,'package.json')).dependencies)
    }
  }
  copyDeps(pkg.dependencies)
  let notices=''
  for(const dep of ['react','react-dom','scheduler','lucide-react','simple-icons','@xterm/xterm','@xterm/addon-search','@xterm/addon-fit','@fontsource-variable/jetbrains-mono']){
    const dir=path.resolve('node_modules',dep)
    const file=fs.readdirSync(dir).find(n=>n.startsWith('LICENSE'))
    if(file)notices+=dep+'\n'+fs.readFileSync(path.join(dir,file),'utf8')+'\n\n'
  }
  fs.writeFileSync(path.join(out,'ThirdPartyNotices.txt'),notices)
  if(fs.existsSync('README.md'))fs.copyFileSync('README.md',path.join(out,'README.md'))
  // Keep the README's relative links usable in the Windows folder and installer.
  fs.mkdirSync(path.join(out,'public'),{recursive:true})
  fs.copyFileSync('public/lantern.svg',path.join(out,'public/lantern.svg'))
  fs.cpSync('docs',path.join(out,'docs'),{recursive:true,
    filter:file=>fs.statSync(file).isDirectory()||/\.(?:png|md)$/i.test(file)})
  assertCleanPackage(out)
  fs.mkdirSync(assets,{recursive:true})
  const png=icon(256)
  fs.writeFileSync(path.join(assets,'icon.png'),png)
  // 供独立编辑窗口等 BrowserWindow 使用，避免显示 Electron 默认图标
  fs.writeFileSync(path.join(app,'desktop','icon.png'),png)
  fs.writeFileSync(path.join(root,'desktop','icon.png'),png)
  console.log('Built',path.join(out,pkg.productName+'.exe'))
  console.log('Credentials stay in %APPDATA%\\Lantern SSH and are not packaged.')
  const builderCli=require.resolve('electron-builder/cli.js')
  const builder=spawnSync(process.execPath,[builderCli,`--prepackaged=${out}`,'--win','nsis','--x64','--publish','never'],{
    stdio:'inherit',cwd:root,env:process.env
  })
  if(builder.status!==0)throw builder.error||Error('安装包打包失败')
  const setup=path.join(root,'release','installer',`Lantern-SSH-${pkg.version}-Setup.exe`)
  if(!fs.existsSync(setup))throw Error('未找到安装包 '+setup)
  console.log('Installer',setup)
}
packageWindows().catch(e=>{console.error(e);process.exitCode=1})
