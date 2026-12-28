import type {Host} from './types'

export type Profile=Pick<Host,'name'|'group'|'host'|'port'|'user'|'auth'>
export type SaveAction='save'|'connect'|'export'
const format='lantern-ssh-host-v1'

// Never transfer a local credential binding, private key path or host identity.
export function profile({name,host,group,port,user,auth}:Profile):Profile {
  return {name:name.trim()||host.trim(),group:group.trim()||'我的主机',host:host.trim(),port,user:user.trim(),auth}
}

export function validProfile(h:Profile) {
  return !!h.host&&!/[\s/\\@\x00-\x1f]/.test(h.host)&&!!h.user&&
    Number.isInteger(h.port)&&h.port>=1&&h.port<=65535&&
    (h.auth==='password'||h.auth==='key')
}

export function newHostId(){
  // HTTP previews outside localhost may only expose getRandomValues.
  if(crypto.randomUUID)return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
}

export function downloadProfile(h:Profile){
  const body=JSON.stringify({format,...profile(h)},null,2)
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([body],{type:'application/json'}))
  link.download='lantern-host.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export async function readProfile(file:File):Promise<Profile>{
  const invalid=new Error('请选择由 Lantern SSH 导出的主机 JSON 文件')
  if(file.size>65536)throw invalid
  let data
  try{data=JSON.parse(await file.text())}catch{throw invalid}
  if(data?.format!==format||!['name','group','host','user'].every(key=>
    typeof data[key]==='string'&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(data[key])
  ))throw invalid
  const h=profile(data)
  if(!validProfile(h))throw invalid
  return h
}
