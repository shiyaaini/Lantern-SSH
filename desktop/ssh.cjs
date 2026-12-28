const { Client } = require('ssh2')
const { createHash } = require('node:crypto')
const { StringDecoder } = require('node:string_decoder')
const fs = require('node:fs')
const posix = require('node:path').posix
const { promisify } = require('node:util')
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')
const basename = require('node:path').basename

const {probe,inventory,parseHardware,parseGPUs}=require('./system.cjs')
const {portsProbe,parsePorts,planRule}=require('./ports.cjs')
const {processProbe,parseProcesses,planKill}=require('./process.cjs')

function collect(conn,script,secret) {
  if(secret!==undefined && (typeof secret!=='string'||/[\r\n\0]/.test(secret)))throw Error('无效的 sudo 口令')
  const prefix=`printf 'LOGIN_UID=%s\\n' "$(id -u)"
printf '%s\\n' "$SSH_CONNECTION" | awk '{print "SSH_PORT="$4;print "SSH_PEER="$1}'
`
  const quote=value=>"'"+value.replaceAll("'","'\\''")+"'"
  const elevation=secret===undefined?'':secret?"sudo -k -S -p '' -- ":"sudo -n -- "
  const command=prefix+elevation+'/bin/sh -c '+quote(script)
  return new Promise((resolve,reject)=>{
    let stream
    const timeout=setTimeout(()=>{
      reject(Error('服务器响应超时，请刷新状态后重试'))
      stream?.close()
    },20000)
    conn.exec(command,(err,ch)=>{
      if(err){clearTimeout(timeout);reject(err);return}
      stream=ch
      let output='',errors='',overflow=false
      ch.setEncoding('utf8')
      ch.on('data',data=>{
        if(output.length+data.length>2*1024*1024){overflow=true;ch.close()}
        else output+=data
      })
      ch.stderr.on('data',data=>{if(errors.length<2048)errors+=data.toString()})
      ch.on('error',reject)
      ch.once('close',code=>{
        clearTimeout(timeout)
        if(overflow)return reject(Error('数据过多，已取消读取以避免显示不完整结果'))
        if(code!==0){
          const msg=/sudo:|password is required/i.test(errors)?'sudo 验证失败，请检查权限或口令':
            (errors.trim()||output.trim().split('\n').at(-1)||'读取失败').slice(0,300)
          reject(Error(msg))
        }else resolve(output)
      })
      ch.end(secret ? secret+'\n' : undefined)
      secret=undefined
    })
  })
}

function parseStats(raw, previous, now = Date.now()) {
  const [os, kernel, cores, uptime, cpu, ram, disk, net] = raw.trim().split(/\r?\n/).slice(-8)
  const numbers = v => v.trim().split(/\s+/).map(Number)
  const ticks = numbers(cpu.replace(/^cpu\s+/, '')).slice(0, 8)
  const total = ticks.reduce((a, b) => a + b, 0)
  const idle = ticks[3] + ticks[4]
  const [mem, available] = numbers(ram)
  const [space, used] = numbers(disk)
  const [rx, tx] = numbers(net)
  if (![total, idle, mem, available, space, used, rx, tx, +cores, +uptime].every(Number.isFinite) || !mem || !space)
    throw Error('该主机未提供完整的 Linux 监控数据')
  const elapsed = previous ? Math.max(0.1, (now - previous.now) / 1000) : 1
  const speed = (n, key) => previous ? Math.max(0, (n - previous[key]) / elapsed) : 0
  const cpuPct = previous && total > previous.total ? 100 * (1 - (idle - previous.idle) / (total - previous.total)) : 0
  const priv = raw.match(/^PRIV=([^,\r\n]*),(\d+),([01])$/m)
  const uid = priv ? Number(priv[2]) : null
  return {
    point: { now, total, idle, rx, tx },
    stats: {
      os, kernel, cores: +cores, uptime: +uptime, cpu: Math.max(0, Math.min(100, cpuPct)),
      gpu:parseGPUs(raw), sampled:!!previous, time:now,
      memory: (mem - available) / mem * 100, mem: mem / 1048576,
      disk: used / space * 100, space: space / 1048576, down: speed(rx,'rx'), up: speed(tx,'tx'),
      user: priv?.[1] || '', uid, root: uid === 0, sudo: priv?.[3] === '1'
    }
  }
}

const linuxEnv = { TERM:'xterm-256color', COLORTERM:'truecolor', LANG:'C.UTF-8', LC_ALL:'C.UTF-8' }
const linuxModes = {
  VINTR:3, VQUIT:28, VERASE:127, VKILL:21, VEOF:4, VEOL:0, VEOL2:0,
  VSTART:17, VSTOP:19, VSUSP:26, VREPRINT:18, VWERASE:23, VLNEXT:22, VDISCARD:15,
  ISTRIP:0, INLCR:0, IGNCR:0, ICRNL:1, IXON:1, IXANY:0, IXOFF:0, IMAXBEL:1,
  ISIG:1, ICANON:1, ECHO:1, ECHOE:1, ECHOK:1, ECHONL:0, IEXTEN:1, ECHOCTL:1, ECHOKE:1,
  OPOST:1, ONLCR:1, OCRNL:0, ONOCR:0, ONLRET:0, CS8:1, PARENB:0,
  TTY_OP_ISPEED:38400, TTY_OP_OSPEED:38400
}
const size = (cols, rows) => ({
  term: 'xterm-256color', cols: Math.min(4096, Math.max(2, cols|0)),
  rows: Math.min(2048, Math.max(1, rows|0)), width:0, height:0,
  modes: linuxModes
})

class Sessions {
  constructor(send, verify) {
    this.items = new Map()
    this.send = send
    this.verify = verify
  }
  get(id) {
    const s = this.items.get(id)
    if (!s?.shell) throw Error('SSH 未连接')
    return s
  }
  close(id) {
    const s = this.items.get(id)
    if (!s) return
    this.items.delete(id)
    clearInterval(s.poll)
    try { s.ftp?.end() } catch {}
    s.ftp = undefined
    s.conn.end()
    s.conn.destroy()
  }
  async openFtp(s) {
    if (s.ftp) return s.ftp
    const ftp = await promisify(s.conn.sftp.bind(s.conn))()
    ftp.on('error', () => { if (s.ftp === ftp) s.ftp = undefined })
    ftp.on('end', () => { if (s.ftp === ftp) s.ftp = undefined })
    ftp.on('close', () => { if (s.ftp === ftp) s.ftp = undefined })
    s.ftp = ftp
    return ftp
  }
  closeAll() { for (const id of this.items.keys()) this.close(id) }
  connect(id, config, cols, rows) {
    if (this.items.has(id)) throw Error('会话已存在')
    const conn = new Client()
    const s = {conn, size: size(cols, rows), port:config.port}
    this.items.set(id, s)
    const target = JSON.stringify([config.host, config.port])
    const emit = (type, payload) => { if (this.items.get(id) === s) this.send(id, type, payload) }
    let reason = '连接已关闭'
    const fail = err => {
      if (this.items.get(id) !== s) return
      const msg = err?.message || reason
      emit('closed', msg)
      this.close(id)
    }
    conn.on('error', fail).once('close', () => fail())
    conn.once('ready', () => {
      const initial=s.size
      conn.shell(initial, { env: linuxEnv }, (err, shell) => {
        if (err) return fail(err)
        if (!this.items.has(id)) return shell.close()
        s.shell = shell
        if(initial!==s.size)shell.setWindow(s.size.rows,s.size.cols,0,0)
        emit('ready')
        this.pipe(shell, txt => emit('data', txt))
        shell.once('close', () => fail())
        const poll = () => {
          if (s.pending || !this.items.has(id)) return
          s.pending = true
          const start = Date.now()
          conn.exec(probe, (err, stream) => {
            if (err) { s.pending = false; emit('monitorError', err.message); return }
            let buffer = ''
            stream.setEncoding('utf8')
            const timeout = setTimeout(() => stream.close(), 8000)
            stream.on('data', buf => { if (buffer.length < 131072) buffer += buf })
            stream.stderr.resume()
            stream.on('error', () => {})
            stream.once('close', () => {
              clearTimeout(timeout)
              s.pending = false
              try {
                const { point, stats } = parseStats(buffer, s.point)
                s.point = point
                emit('stats', {...stats, latency: point.now - start})
              } catch (err) { emit('monitorError', err.message) }
            })
          })
        }
        poll()
        s.poll = setInterval(poll, 3000)
      })
    })
    try {
      conn.connect({...config, readyTimeout: 60000, keepaliveInterval: 15000,
        hostVerifier: (key, callback) => {
          const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
          Promise.resolve(this.verify(target, fingerprint)).then(ok => {
            if (!this.items.has(id)) return
            if (!ok) reason = '未信任此服务器'
            callback(ok)
          }).catch(err => { reason = err.message; callback(false) })
        }
      })
    } catch (err) { fail(err) }
  }
  async inspect(id,kind,secret){
    const s=this.get(id)
    if(kind==='hardware')return parseHardware(await collect(s.conn,inventory,secret))
    if(kind==='processes')return parseProcesses(await collect(s.conn,processProbe,secret))
    if(kind!=='ports')throw Error('未知的读取操作')
    if(s.changing)throw Error('正在更新端口规则')
    const raw=await collect(s.conn,portsProbe,secret)
    s.report=parsePorts(raw,s.port)
    return s.report
  }
  async killProcess(id,pid,signal,secret){
    const s=this.get(id)
    const script=planKill(pid,signal||'TERM')+'\n'+processProbe
    return parseProcesses(await collect(s.conn,script,secret))
  }
  async firewall(id,change,apply,secret){
    const s=this.get(id)
    if(s.changing)throw Error('正在更新端口规则')
    const script=planRule(s.report,change)
    if(!apply)return script
    s.changing=true
    try{
      const command='export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin\nset -e\n'+script+'\nset +e\n'+portsProbe
      const raw=await collect(s.conn,command,s.report.root?undefined:secret??'')
      const next=parsePorts(raw,s.port)
      s.report=next
      const verified=change.operation==='enable'?next.state==='active':
        next.rules.some(r=>r.port===change.port&&r.protocol===change.protocol&&r.operation===change.operation&&!r.scope&&r.zone===(change.zone||''))
      if(!verified)
        throw Error('命令已返回，但未能确认相应规则，请刷新核对')
      return next
    }finally{s.changing=false}
  }
  pipe(ch, send) {
    for (const output of [ch, ch.stderr]) {
      const decoder = new StringDecoder('utf8')
      output.on('data', buf => send(decoder.write(buf)))
      output.on('end', () => { const rest = decoder.end(); if (rest) send(rest) })
      output.on('error', err => send('\r\n' + err.message + '\r\n'))
    }
  }
  run(id, command, cols, rows) {
    const s = this.get(id)
    if (s.job) throw Error('此主机上已有任务在运行')
    if (!command || command.length > 48000 || command.includes('\u0000')) throw Error('命令无效或过长')
    const initial=s.jobSize=size(cols,rows)
    s.job = {}
    s.conn.exec(command, {pty: initial}, (err, ch) => {
      const finish = (code, signal) => {
        s.job = undefined
        this.send(id, 'exit', { code, signal })
      }
      if (err) { this.send(id, 'output', err.message); finish(null); return }
      s.job = ch
      if(initial!==s.jobSize)ch.setWindow(s.jobSize.rows,s.jobSize.cols,0,0)
      this.pipe(ch, data => this.send(id, 'output', data))
      ch.once('close', finish)
    })
  }
  input(id, data, task) {
    const s = this.items.get(id)
    const ch = task ? s?.job : s?.shell
    if (ch?.writable && (typeof data === 'string'||data instanceof Uint8Array)) ch.write(data)
  }
  resize(id, cols, rows, task) {
    const s = this.items.get(id)
    if (!s) return
    const dim = size(cols, rows)
    const previous=task?s.jobSize:s.size
    if(previous?.cols===dim.cols&&previous.rows===dim.rows)return
    if (task) s.jobSize=dim
    else s.size = dim
    const ch = task ? s.job : s.shell
    if (ch?.writable) ch.setWindow(dim.rows, dim.cols, 0, 0)
  }
  async files(id, action, remote, local, report) {
    const s = this.get(id)
    const ftp = await this.openFtp(s)
    const call = (method, ...args) => promisify(ftp[method].bind(ftp))(...args)
    const copy = async (src, dest, total, name) => {
      let done = 0, last = 0
      src.on('data', chunk => {
        done += chunk.length
        const now = Date.now()
        if (now - last < 80 && done < total) return
        last = now
        report?.(done, total, name)
      })
      report?.(0, total, name)
      await pipeline(src, dest)
      report?.(total, total, name)
    }
    try {
      if (action === 'list') {
        const dir = await call('realpath', remote || '.')
        const rows = await call('readdir', dir)
        return { dir, items: rows.filter(f => !['.', '..'].includes(f.filename) && !f.filename.includes('/')).map(f => ({
          name: f.filename, folder: f.attrs.isDirectory(), link: f.attrs.isSymbolicLink(), size: f.attrs.size, time: f.attrs.mtime
        })) }
      }
      if (action === 'mkdir') return await call('mkdir', remote)
      if (action === 'remove') {
        try { await call('unlink', remote) }
        catch { await call('rmdir', remote) }
        return true
      }
      if (action === 'rename') {
        if (typeof local !== 'string' || !local || /[\\/\x00]/.test(posix.basename(local))) throw Error('无效的名称')
        await call('rename', remote, local)
        return true
      }
      if (action === 'read') {
        let size = 0
        try { size = (await call('stat', remote)).size } catch {}
        if (size > 1024 * 1024) throw Error('文件超过 1 MB，请下载后编辑')
        const chunks = []
        for await (const chunk of ftp.createReadStream(remote)) {
          chunks.push(chunk)
          if (chunks.reduce((n, c) => n + c.length, 0) > 1024 * 1024) throw Error('文件超过 1 MB，请下载后编辑')
        }
        const buf = Buffer.concat(chunks)
        if (buf.includes(0)) throw Error('该文件不是可编辑的文本')
        return { content: buf.toString('utf8') }
      }
      if (action === 'write') {
        if (typeof local !== 'string' || local.length > 1024 * 1024) throw Error('内容过大或无效')
        await pipeline(Readable.from(Buffer.from(local, 'utf8')), ftp.createWriteStream(remote))
        return true
      }
      if (action === 'download') {
        const name = posix.basename(remote)
        let total = 0
        try { total = (await call('stat', remote)).size } catch {}
        await copy(ftp.createReadStream(remote), fs.createWriteStream(local, {flags:'wx'}), total, name)
        return true
      }
      if (action === 'upload') {
        let name, src, total
        if (local && typeof local === 'object') {
          name = basename(String(local.name || '').replace(/[\\/]/g, ''))
          if (!name || name === '.' || name === '..') throw Error('无效的文件名')
          const buf = Buffer.from(local.data)
          src = Readable.from(buf)
          total = buf.length
        } else {
          name = basename(local)
          total = fs.statSync(local).size
          src = fs.createReadStream(local)
        }
        await copy(src, ftp.createWriteStream(posix.join(remote, name), {flags:'wx'}), total, name)
        return true
      }
      throw Error('未知文件操作')
    } catch (err) {
      if (String(err.message||err).includes('No response from server')) s.ftp = undefined
      throw err
    }
  }
  async copyBetween(fromId, toId, remotes, destDir, report) {
    if (!Array.isArray(remotes) || !remotes.length) throw Error('未选择要复制的文件')
    if (remotes.length > 50) throw Error('一次最多复制 50 个文件')
    if (typeof destDir !== 'string' || !destDir.trim()) throw Error('无效的目标目录')
    if (fromId === toId) throw Error('请选择另一台服务器')
    const src = this.get(fromId)
    const dst = this.get(toId)
    const srcFtp = await this.openFtp(src)
    const dstFtp = await this.openFtp(dst)
    const call = (ftp, method, ...args) => promisify(ftp[method].bind(ftp))(...args)
    const targetDir = await call(dstFtp, 'realpath', destDir.trim() || '.')
    for (let i = 0; i < remotes.length; i++) {
      const remote = remotes[i]
      if (typeof remote !== 'string' || !remote || remote.includes('\0')) throw Error('无效的源路径')
      const name = posix.basename(remote)
      if (!name || name === '.' || name === '..') throw Error('无效的文件名')
      let attrs
      try { attrs = await call(srcFtp, 'stat', remote) }
      catch { throw Error('无法读取 ' + name) }
      if (attrs.isDirectory()) throw Error('暂不支持复制目录：' + name)
      if (attrs.isSymbolicLink?.()) throw Error('暂不支持复制链接：' + name)
      const dest = posix.join(targetDir, name)
      try {
        await call(dstFtp, 'stat', dest)
        throw Error('目标已存在：' + name)
      } catch (err) {
        if (String(err.message || err).includes('目标已存在')) throw err
      }
      const total = attrs.size || 0
      report?.(0, total, name, i, remotes.length)
      let done = 0, last = 0
      const reader = srcFtp.createReadStream(remote)
      reader.on('data', chunk => {
        done += chunk.length
        const now = Date.now()
        if (now - last < 80 && done < total) return
        last = now
        report?.(done, total, name, i, remotes.length)
      })
      await pipeline(reader, dstFtp.createWriteStream(dest, {flags: 'wx'}))
      report?.(total, total, name, i, remotes.length)
    }
    return {dir: targetDir, count: remotes.length}
  }
}
module.exports = { Sessions, parseStats, probe, collect }

