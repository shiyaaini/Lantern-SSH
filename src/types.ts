export type Host = {
  id:string; name:string; host:string; port:number; group:string; user:string
  auth:'password'|'key'; keyFile:string; remember:boolean; os?:string
}
export function sameConnection(a:Host,b:Host) {
  return a.host===b.host && a.port===b.port && a.user===b.user && a.auth===b.auth && a.keyFile===b.keyFile
}
export type Stats = {
  os:string; kernel:string; cores:number; uptime:number; cpu:number; memory:number
  mem:number; disk:number; space:number; down:number; up:number; latency:number
  gpu:GPU[]; sampled:boolean; time:number
  user?:string; uid?:number|null; root?:boolean; sudo?:boolean
}
export type GPU={id:string; name?:string; usage?:number|null; used?:number|null; total?:number|null; temp?:number|null}
export type Hardware={
  cpu:string; arch:string; cores:number|null; distro:string; release:string; manager?:string
  memory:{slot?:string;type?:string;model?:string;brand?:string;size?:string;speed?:string}[]
  video:GPU[]
}
export type Protocol='tcp'|'udp'
export type Change={port:number;protocol:Protocol;operation:'allow'|'deny';zone:string}|{operation:'enable'}
export type PortReport={
  manager:'ufw'|'firewalld'|'none';state:'active'|'inactive'|'restricted'|'unknown'
  root:boolean;elevated:boolean;sshPorts:number[];socketError:boolean;remote?:number;peer?:string
  listeners:{port:number;protocol:Protocol;address:string;process:string}[]
  rules:{port:number;protocol:Protocol|'both';operation:string;scope:string;zone:string}[]
  zones:{name:string;services:string[]}[];defaultZone:string;extra:string[];updated:number
}
export type Proc={pid:number;user:string;cpu:number;mem:number;etime:string;stat:string;name:string;args:string}
export type ProcessReport={items:Proc[];root:boolean;user:string;updated:number}
export type ChatMessage = {role:'user'|'assistant'; content:string}
export type AIConfig = {base?:string; model?:string; saved?:boolean}
export type FileEntry = {name:string; folder:boolean; link?:boolean; size:number; time:number}
export type FileList = {dir:string; items:FileEntry[]}
export type LogEntry = {host:string; name:string; time:string; status:string; code?:string; recipe?:string; ai?:boolean; mirror?:string}
export type Options = {fontSize:number; blink:boolean; scrollback:number; theme:import('./theme').ThemeId}
export type FilePayload = {local?:string; name?:string; data?:Uint8Array; content?:string; to?:string}
export type FileProgress = {action:string; name:string; done:number; total:number}
export type EditorDraft = {sessionId:string; path:string; name:string; content:string; theme?:string}
export type EventName = 'ready'|'closed'|'stats'|'data'|'monitorError'|'output'|'exit'|'file'
/** SSH 认证/账号密码类失败（可弹窗让用户重填） */
export function isAuthFailure(msg:string){
  return /all configured authentication methods failed|permission denied|authentication (?:failed|failure)|auth fail|无法认证|登录失败|invalid (?:password|passphrase)|incorrect (?:password|passphrase)|bad passphrase|no authentication methods/i.test(msg||'')
}
declare global {
  interface Window {
    lantern?: {
      window(action:string, extra?:string):Promise<string|void>
      connect(id:string, host:Host, password:string, cols:number, rows:number):Promise<void>
      disconnect(id:string):Promise<void>
      input(id:string, data:string|Uint8Array, task?:boolean):void
      resize(id:string, cols:number, rows:number, task?:boolean):void
      credentials(h:Host, password:string, remember:boolean):Promise<void>
      forget(h:Host):Promise<boolean>
      key():Promise<string|undefined>
      run(id:string, command:string, cols:number, rows:number):Promise<void>
      files(id:string, action:'list'|'mkdir'|'upload'|'download'|'read'|'write'|'remove'|'rename', path:string, extra?:string|FilePayload):Promise<FileList|boolean|{content:string}>
      copyFiles?(fromId:string, toId:string, remotes:string[], destDir:string):Promise<{dir:string;count:number}>
      inspect(id:string,kind:'hardware',secret?:string):Promise<Hardware>
      inspect(id:string,kind:'ports',secret?:string):Promise<PortReport>
      inspect(id:string,kind:'processes',secret?:string):Promise<ProcessReport>
      killProcess(id:string,pid:number,signal?:string,secret?:string):Promise<ProcessReport>
      firewall(id:string,change:Change,apply:false):Promise<string>
      firewall(id:string,change:Change,apply:true,secret?:string):Promise<PortReport>
      openEditor?(draft:EditorDraft):Promise<void>
      editorDraft?():Promise<EditorDraft>
      editorSaved?(info:{sessionId:string;path:string}):Promise<void>
      onEditorSaved?(callback:(info:{sessionId:string;path:string})=>void):()=>void
      aiConfig():Promise<AIConfig>
      saveAI(base:string,model:string,key:string,retain:boolean):Promise<AIConfig>
      ask(history:ChatMessage[]):Promise<string>
      listen(callback:(id:string,type:EventName,payload:any)=>void):()=>void
      hotkey(callback:(action:string)=>void):()=>void
    }
  }
}
export const api = window.lantern
export const errorText = (e:unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method .*?: Error: /,'')
export async function clipWrite(text:string){
  if(!text)return false
  try{if(api){await api.window('copy',text);return true}}catch{}
  try{await navigator.clipboard.writeText(text);return true}catch{}
  const el=document.createElement('textarea')
  el.value=text
  el.setAttribute('readonly','')
  el.style.cssText='position:fixed;left:-9999px;top:0'
  document.body.appendChild(el)
  el.select()
  const ok=document.execCommand('copy')
  el.remove()
  return ok
}
export async function clipRead(){
  try{if(api)return String(await api.window('clip')||'')}catch{}
  try{return await navigator.clipboard.readText()}catch{return ''}
}
export function asPlain(text:string){
  return text
    .replace(/\u00a0/g,' ')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g,'')
    .replace(/\x1b(?:[@-Z\\-_]|\[(?:[0-9;?]*[ -/]*)[@-~])/g,'')
    .replace(/\r\n/g,'\n').replace(/\r/g,'\n')
    .split('\n').map(line=>line.replace(/[ \t]+$/,'')).join('\n')
}
export const gb = (n:number) => n>0&&n<0.1 ? Math.round(n*1024)+' MiB' : n.toFixed(n >= 100 ? 0 : 1).replace(/\.0$/,'') + ' GiB'
export function bytes(n:number) {
  if (n >= 1048576) return (n/1048576).toFixed(2) + ' MB'
  if (n >= 1024) return (n/1024).toFixed(1) + ' KB'
  return Math.floor(n) + ' B'
}
export function read<T>(key:string, fallback:T):T {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback } catch { return fallback }
}
export function prettyTime(t:number) {
  return Math.floor(t/86400) + ' 天 ' + Math.floor(t/3600%24) + ' 小时 ' + Math.floor(t/60%60) + ' 分钟'
}
