const { contextBridge, ipcRenderer } = require('electron')
const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args)
contextBridge.exposeInMainWorld('lantern', {
  window:invoke('window'), connect:invoke('connect'), disconnect:invoke('disconnect'),
  credentials:invoke('credentials'), forget:invoke('forget'), key:invoke('key'), files:invoke('files'),
  copyFiles:invoke('copy-files'),
  inspect:invoke('inspect'), killProcess:invoke('kill-process'), firewall:invoke('firewall'),
  openEditor:invoke('open-editor'), editorDraft:invoke('editor-draft'), editorSaved:invoke('editor-saved'),
  aiConfig:invoke('ai-config'), saveAI:invoke('ai-save'), ask:invoke('ai'), run:invoke('run'),
  input:(...args) => ipcRenderer.send('input', ...args),
  resize:(...args) => ipcRenderer.send('resize', ...args),
  listen:fn => {
    const listener = (_e, ...args) => fn(...args)
    ipcRenderer.on('ssh-event', listener)
    return () => ipcRenderer.removeListener('ssh-event', listener)
  },
  hotkey:fn => {
    const listener = (_e, action) => fn(action)
    ipcRenderer.on('hotkey', listener)
    return () => ipcRenderer.removeListener('hotkey', listener)
  },
  onEditorSaved:fn => {
    const listener = (_e, info) => fn(info)
    ipcRenderer.on('editor-saved', listener)
    return () => ipcRenderer.removeListener('editor-saved', listener)
  }
})
