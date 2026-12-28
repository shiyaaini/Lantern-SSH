const { app, BrowserWindow, Menu, ipcMain, dialog, safeStorage, clipboard } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { Sessions } = require('./ssh.cjs')
const { endpoint, ask } = require('./assistant.cjs')
// 部分设备 GPU / 驱动异常会导致白屏或进程直接退出，启动前关闭硬件加速
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-gpu-compositing')
process.on('uncaughtException', err => {
  if (String(err && err.message).includes('No response from server')) return
  if (win && !win.isDestroyed()) dialog.showErrorBox('Error', err.stack || String(err))
  else console.error(err)
})

const root = path.join(__dirname, '../dist/index.html')
const vault = path.join(app.getPath('userData'), 'vault.json')
const windowIcon = [
  path.join(__dirname, 'icon.png'),
  path.join(__dirname, '../build/icon.png'),
].find(file => fs.existsSync(file))
let win, db
const editors = new Map()
function save() {
  fs.writeFileSync(vault + '.tmp', JSON.stringify(db), {mode:0o600})
  fs.renameSync(vault + '.tmp', vault)
}
function appOrigin() {
  return pathToFileURL(root).href
}
function isAppUrl(url) {
  const base = appOrigin()
  return url === base || url.startsWith(base + '?') || url.startsWith(base + '#')
}
function windows() {
  return [win, ...[...editors.values()].map(e => e.win)].filter(w => w && !w.isDestroyed())
}
function windowOf(sender) {
  return windows().find(w => w.webContents === sender)
}
const storeSecret = async text => (await safeStorage.encryptStringAsync(text)).toString('base64')
const reveal = async code => code ? (await safeStorage.decryptStringAsync(Buffer.from(code, 'base64'))).result : ''
const targetOf = h => JSON.stringify([h.host, h.port])
const binding = h => JSON.stringify([h.host, h.port, h.user, h.auth, h.keyFile])
const ssh = new Sessions((...args) => {
  if (win && !win.isDestroyed()) win.webContents.send('ssh-event', ...args)
}, async (target, key) => {
  const [host, port] = JSON.parse(target)
  const known = db.hosts[target]
  if (known === key) return true
  if (known) {
    await dialog.showMessageBox(win, {type:'error', title:'主机身份发生变化', message:'已拒绝连接 ' + host + ':' + port,
      detail:'保存的指纹与服务器提供的指纹不同。请联系管理员核实。\n\n原指纹 ' + known + '\n新指纹 ' + key})
    return false
  }
  const answer = await dialog.showMessageBox(win, {type:'question', title:'首次连接', message:'是否信任 ' + host + ':' + port + '？',
    detail:'通过可信渠道核对服务器公钥指纹后再继续。\n\n' + key,
    buttons:['取消', '信任并连接'], defaultId:0, cancelId:0, noLink:true})
  if (answer.response !== 1 || (db.hosts[target] && db.hosts[target] !== key)) return false
  db.hosts[target] = key
  save()
  return true
})
function check(event) {
  const host = windowOf(event.sender)
  return !!(host && event.senderFrame === host.webContents.mainFrame && isAppUrl(event.senderFrame.url))
}
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!check(event)) throw Error('请求来源无效')
    return fn(...args)
  })
}
function handleEvent(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!check(event)) throw Error('请求来源无效')
    return fn(event, ...args)
  })
}
function validId(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('主机标识无效')
  return id
}
handle('credentials', async (h, password, remember) => {
  const id = validId(h.id)
  if (!remember) delete db.secrets[id]
  else if (password) db.secrets[id] = {target:binding(h), data:await storeSecret(password)}
  else if (db.secrets[id]?.target !== binding(h)) throw Error('请重新填写密码或口令')
  save()
})
handle('forget', async h => {
  const target = targetOf(h)
  if (!db.hosts[target]) return false
  const answer = await dialog.showMessageBox(win,{type:'warning', message:'移除 ' + h.host + ':' + h.port + ' 的信任记录？',
    detail:'仅在确认服务器已更换密钥后操作。下次连接需要重新核对指纹。', buttons:['取消','移除'], defaultId:0, cancelId:0})
  if (answer.response !== 1) return false
  delete db.hosts[target]
  save()
  return true
})
handle('key', async () => {
  const file = await dialog.showOpenDialog(win, {title:'选择 SSH 私钥', properties:['openFile']})
  return file.filePaths[0]
})
handle('connect', async (id, h, password, cols, rows) => {
  validId(id)
  if (!h.host || /[\s\x00-\x1f]/.test(h.host) || !h.user || !Number.isInteger(h.port) || h.port < 1 || h.port > 65535)
    throw Error('请检查主机地址、端口和用户名')
  if (h.demo) throw Error('演示主机不能建立真实连接')
  const saved = db.secrets[validId(h.id)]
  if (!password && saved?.target === binding(h)) password = await reveal(saved.data)
  const config = {host:h.host, port:h.port, username:h.user}
  if (h.auth === 'key') {
    if (!path.isAbsolute(h.keyFile) || !fs.statSync(h.keyFile).isFile() || fs.statSync(h.keyFile).size > 1024 * 1024)
      throw Error('请选择有效的私钥文件')
    config.privateKey = fs.readFileSync(h.keyFile)
    if (password) config.passphrase = password
  } else config.password = password
  ssh.connect(id, config, cols, rows)
})
handle('files', async (id, action, remote, extra) => {
  ssh.get(id)
  if (action === 'read') return ssh.files(id, 'read', remote)
  if (action === 'remove') return ssh.files(id, 'remove', remote)
  if (action === 'rename') {
    const dest = extra && typeof extra === 'object' ? extra.to : extra
    if (typeof dest !== 'string') throw Error('无效的名称')
    return ssh.files(id, 'rename', remote, dest)
  }
  if (action === 'write') {
    const content = extra && typeof extra === 'object' ? extra.content : extra
    if (typeof content !== 'string') throw Error('无效的文件内容')
    return ssh.files(id, 'write', remote, content)
  }
  let local
  if (action === 'upload') {
    if (typeof extra === 'string') local = extra
    else if (extra?.local) local = extra.local
    else if (extra?.data != null && extra?.name) local = {name: extra.name, data: extra.data}
    else local = (await dialog.showOpenDialog(win, {title:'上传到 ' + remote, properties:['openFile']})).filePaths[0]
    if (typeof local === 'string' && (!path.isAbsolute(local) || !fs.statSync(local).isFile())) throw Error('无效的本地文件')
  } else if (action === 'download') {
    const basename = path.posix.basename(remote).replace(/[\\:*?"<>|\x00-\x1f]/g,'_')
    local = extra?.local || (await dialog.showSaveDialog(win, {title:'另存为新文件', defaultPath:basename})).filePath
  }
  if (['upload','download'].includes(action) && !local) return false
  const report = (done, total, name) => {
    if (win && !win.isDestroyed()) win.webContents.send('ssh-event', id, 'file', {action, name, done, total})
  }
  return (await ssh.files(id, action, remote, local, report)) ?? true
})
handle('copy-files', async (fromId, toId, remotes, destDir) => {
  validId(fromId)
  validId(toId)
  const report = (done, total, name, index, count) => {
    if (win && !win.isDestroyed()) win.webContents.send('ssh-event', fromId, 'file', {
      action: 'copy', name, done, total, index, count
    })
  }
  return ssh.copyBetween(fromId, toId, remotes, destDir, report)
})
handle('ai-config', () => ({base:db.ai.base, model:db.ai.model, saved:!!db.ai.key}))
handle('ai-save', async (base, model, key, retain) => {
  if (base) endpoint(base)
  if (!!base !== !!model) throw Error('请同时填写接口地址和模型名')
  const encrypted = key && base ? await storeSecret(key) : (retain && base === db.ai.base ? db.ai.key : '')
  db.ai = {base, model, key:encrypted}
  save()
  return {base, model, saved:!!encrypted}
})
handle('ai', async messages => {
  const config = db.ai
  return ask(config, await reveal(config.key), messages)
})
handle('run', (...args) => ssh.run(...args))
handle('inspect', (...args) => ssh.inspect(...args))
handle('kill-process', (...args) => ssh.killProcess(...args))
handle('firewall', (...args) => ssh.firewall(...args))
handle('disconnect', id => ssh.close(id))
handle('open-editor', async draft => {
  if (!draft || typeof draft !== 'object') throw Error('无效的编辑内容')
  const sessionId = validId(draft.sessionId)
  if (typeof draft.path !== 'string' || !draft.path || typeof draft.name !== 'string' || !draft.name) throw Error('无效的文件路径')
  if (typeof draft.content !== 'string') throw Error('无效的文件内容')
  if (Buffer.byteLength(draft.content, 'utf8') > 1024 * 1024) throw Error('文件超过 1 MB')
  ssh.get(sessionId)
  for (const entry of editors.values()) {
    if (entry.draft.sessionId === sessionId && entry.draft.path === draft.path && !entry.win.isDestroyed()) {
      entry.win.focus()
      return
    }
  }
  const child = new BrowserWindow({
    width: 980, height: 740, minWidth: 560, minHeight: 400,
    title: draft.name + ' — Lantern SSH',
    icon: windowIcon, backgroundColor: '#101218', show: false,
    webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}
  })
  const editorId = child.webContents.id
  const record = {win: child, draft: {...draft, sessionId, content: draft.content, name: draft.name, path: draft.path, theme: draft.theme}}
  editors.set(editorId, record)
  child.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  child.webContents.on('will-navigate', event => event.preventDefault())
  child.webContents.session.setPermissionRequestHandler((_c, p, cb) => cb(p === 'clipboard-read' || p === 'clipboard-sanitized-write'))
  child.on('closed', () => editors.delete(editorId))
  child.once('ready-to-show', () => { if (!child.isDestroyed()) child.show() })
  await child.loadFile(root, {search: 'view=editor'})
})
handleEvent('editor-draft', event => {
  const entry = editors.get(event.sender.id)
  if (!entry) throw Error('无编辑会话')
  return entry.draft
})
handleEvent('editor-saved', (event, info) => {
  const entry = editors.get(event.sender.id)
  if (!entry) throw Error('无编辑会话')
  if (!info || info.sessionId !== entry.draft.sessionId || info.path !== entry.draft.path) throw Error('保存信息不匹配')
  if (win && !win.isDestroyed()) win.webContents.send('editor-saved', {sessionId: info.sessionId, path: info.path})
})
for (const method of ['input','resize']) {
  ipcMain.on(method, (e,...args) => { if (check(e)) ssh[method](...args) })
}
handleEvent('window', (event, action, extra) => {
  const host = windowOf(event.sender) || win
  if (action === 'copy') {
    if (typeof extra !== 'string') throw Error('无效内容')
    clipboard.writeText(extra)
    return
  }
  if (action === 'clip') return clipboard.readText()
  if (action === 'paste' && host?.isFocused()) host.webContents.paste()
  if (action === 'min') host?.minimize()
  if (action === 'max') host?.isMaximized() ? host.unmaximize() : host?.maximize()
  if (action === 'close') host?.close()
})
app.whenReady().then(async () => {
  try {
    db = fs.existsSync(vault) ? JSON.parse(fs.readFileSync(vault, 'utf8')) : {hosts:{}, secrets:{}, ai:{}}
  } catch {
    dialog.showErrorBox('读取设置失败', '请备份并检查 ' + vault)
    return app.quit()
  }
  Menu.setApplicationMenu(null)
  win = new BrowserWindow({width:1460, height:930, minWidth:1000, minHeight:650,
    frame:false, show:false, icon:windowIcon, backgroundColor:'#101218',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'), contextIsolation:true, nodeIntegration:false, sandbox:true}
  })
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_c,p,cb) => cb(p==='clipboard-read'||p==='clipboard-sanitized-write'))
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control || !input.shift || input.alt || input.meta) return
    const key = String(input.code || input.key || '').toLowerCase()
    if (key === 'keyc' || key === 'c') {
      event.preventDefault()
      win.webContents.send('hotkey', 'copy')
    } else if (key === 'keyv' || key === 'v') {
      event.preventDefault()
      win.webContents.send('hotkey', 'paste')
    }
  })
  win.webContents.on('render-process-gone', () => ssh.closeAll())
  win.webContents.on('did-start-loading', () => ssh.closeAll())
  win.once('ready-to-show', () => win.show())
  win.on('close', e => {
    if (ssh.items.size && dialog.showMessageBoxSync(win, {
      type:'question', message:'断开所有 SSH 会话并退出？', detail:'运行中的任务可能被中断。',
      buttons:['取消','断开并退出'], defaultId:0, cancelId:0
    }) !== 1) { e.preventDefault(); return }
    for (const entry of [...editors.values()]) {
      if (!entry.win.isDestroyed()) entry.win.destroy()
    }
    editors.clear()
    ssh.closeAll()
  })
  await win.loadFile(root)
})
app.on('window-all-closed', () => app.quit())

