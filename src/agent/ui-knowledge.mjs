import {createHash,randomUUID} from 'node:crypto';
import {open,lstat,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {isAbsolute,join} from 'node:path';
const maxBytes=64*1024,ttl=30*24*3600*1000;
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const risky=/sso|oauth|openid|login|logout|connexion|register|inscription|password|secret|token|callback|authorize|oidc|api|delete|remove|create|edit|update|payment|mot de passe|identifiant|supprim|modifier|créer|payer|enregistrer|submit/i;
const route=value=>typeof value==='string'&&value.length<=120&&/^\/(?:[A-Za-z_-]+\/)*[A-Za-z_-]*$/.test(value)&&!value.includes('//')&&!risky.test(value);
export function observation(label,from,to,origin){
 if(typeof label!=='string'||!/^\p{L}[\p{L} ’'-]{0,59}$/u.test(label)||risky.test(label))return null;
 try{const a=new URL(from),b=new URL(to);if([a,b].some(u=>u.origin!==origin||u.username||u.password||u.search||u.hash||!route(u.pathname)))return null;return {label,from:a.pathname,to:b.pathname};}catch{return null;}
}
async function fileFor(env,workspace,project,signature,environment){
 const dir=env.IVS_UI_KNOWLEDGE_DIR,role=env.IVS_UI_KNOWLEDGE_SCOPE;
 if(!dir||!isAbsolute(dir)||!/^[-a-zA-Z_]{1,48}$/.test(role??'')||!guid.test(workspace??'')||!guid.test(project??'')||! /^[a-f0-9]{64}$/i.test(signature??'')||!['Local','Staging'].includes(environment))return null;
 const info=await lstat(dir);if(!info.isDirectory()||info.isSymbolicLink()||process.platform!=='win32'&&(info.mode&0o077)!==0)return null;
 const key=createHash('sha256').update(JSON.stringify([workspace.toLowerCase(),project.toLowerCase(),signature.toUpperCase(),environment,role])).digest('hex');
 return join(dir,key+'.json');
}
function clean(v,now){
 return v&&typeof v.label==='string'&&/^\p{L}[\p{L} ’'-]{0,59}$/u.test(v.label)&&!risky.test(v.label)&&route(v.from)&&route(v.to)&&Number.isSafeInteger(v.seen)&&v.seen<=now&&now-v.seen<=ttl;
}
async function read(path,now){
 let handle;try{const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.size>maxBytes||process.platform!=='win32'&&(info.mode&0o077)!==0)return [];handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const opened=await handle.stat();if(opened.size>maxBytes||!opened.isFile())return [];const buffer=Buffer.alloc(maxBytes+1);const {bytesRead}=await handle.read(buffer,0,buffer.length,0);if(bytesRead>maxBytes)return [];const v=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));return v?.version===1&&Array.isArray(v.links)?v.links.slice(0,100).filter(x=>clean(x,now)).map(({label,from,to,seen})=>({label,from,to,seen})):[];}catch{return [];}finally{await handle?.close().catch(()=>{});}
}
export async function rememberUi(env,scope,links){
 let temp;try{const path=await fileFor(env,scope.workspaceId,scope.projectId,scope.signature,scope.environment);if(!path||!links.length)return;
 const now=Date.now(),merged=new Map((await read(path,now)).map(v=>[JSON.stringify([v.label,v.from,v.to]),v]));
 for(const link of links.slice(0,24)){const v={...link,seen:now};if(clean(v,now))merged.set(JSON.stringify([v.label,v.from,v.to]),{label:v.label,from:v.from,to:v.to,seen:now});}
 temp=path+'.'+randomUUID()+'.tmp';const handle=await open(temp,'wx',0o600);try{await handle.writeFile(JSON.stringify({version:1,links:[...merged.values()].sort((a,b)=>b.seen-a.seen).slice(0,100)}));}finally{await handle.close();}await rename(temp,path);temp=null;
 }catch{/* Optional local cache never blocks a production. */}finally{if(temp)await unlink(temp).catch(()=>{});}
}
export async function knownUiLabels(env,workspaceId,request){
 try{const path=await fileFor(env,workspaceId,request?.projectId,request?.applicationSignature,request?.source?.environment);if(!path)return [];
 const s=request.source.scene,authored=[s.given,s.when,s.then,s.instructions,s.expected].join(' ').normalize('NFC').toLowerCase();
 return [...new Set((await read(path,Date.now())).map(x=>x.label).filter(label=>authored.includes(label.normalize('NFC').toLowerCase())))].slice(0,12);
 }catch{return [];}
}
