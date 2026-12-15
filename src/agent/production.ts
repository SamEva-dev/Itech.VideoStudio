import {uploadVerifiedCapture} from './capture-upload.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function pollProduction(target:URL,key:string,signal:AbortSignal,ready:(signal:AbortSignal)=>boolean|Promise<boolean>,send:typeof fetch=fetch,renewEveryMs=30000,capture?:(bundle:unknown,signal:AbortSignal,runId:string)=>Promise<boolean|string>):Promise<number>{
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/production-worker/');
 const work=new AbortController();const active=AbortSignal.any([signal,work.signal]);
 const post=(path:string,body?:object,s:AbortSignal=active)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([s,AbortSignal.timeout(path.endsWith('/renew')?65000:15000)])});
 const response=await post('/claim');if(response.status!==200){await response.body?.cancel();return response.status;}
 const run=(await response.json())?.run;
 if(!run||typeof run.id!=='string'||typeof run.leaseId!=='string'||!uuid.test(run.id)||!uuid.test(run.leaseId)||run.stage!=='preflight'||run.state!=='running')throw Error('Invalid production run');
 if(active.aborted)return 0;
 let lost=0; const renewal=new AbortController();
 const loop=(async()=>{try{while(!renewal.signal.aborted&&!active.aborted){await delay(renewEveryMs,undefined,{signal:AbortSignal.any([active,renewal.signal])});const result=await post(`/${run.id}/renew`,{leaseId:run.leaseId});await result.body?.cancel();if(result.status!==204){lost=result.status;work.abort();return;}}}catch{if(!renewal.signal.aborted&&!signal.aborted){lost=503;work.abort();}}})();
 try{
  let value=await ready(active);let completion='complete';
  if(value===true&&capture&&!active.aborted){
   const start=await post(`/${run.id}/begin-capture`,{leaseId:run.leaseId,ready:true});
   if(start.status===422){await start.body?.cancel();value=false;}else{
    if(start.status!==200){await start.body?.cancel();return start.status;}
    completion='complete-capture';
    const bundle=(await start.json())?.captureBundle;
    try{
     const captured=await capture(bundle,active,run.id);
     if(typeof captured==='string'){
      await uploadVerifiedCapture({reportPath:captured,bundle,base,runId:run.id,leaseId:run.leaseId,key,signal:active,send});
      completion='complete-upload';value=true;
     }else value=captured;
    }catch{value=false;}
   }
  }
  renewal.abort();await loop;
  if(lost||active.aborted)return lost;
  const result=await post(`/${run.id}/${completion}`,{leaseId:run.leaseId,ready:value===true});await result.body?.cancel();return result.status;
 }finally{renewal.abort();await loop;work.abort();}
}
