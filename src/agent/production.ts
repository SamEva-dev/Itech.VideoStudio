import {setTimeout as delay} from 'node:timers/promises';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function pollProduction(target:URL,key:string,signal:AbortSignal,ready:(signal:AbortSignal)=>boolean|Promise<boolean>,send:typeof fetch=fetch,renewEveryMs=30000):Promise<number>{
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/production-worker/');
 const work=new AbortController();const active=AbortSignal.any([signal,work.signal]);
 const post=(path:string,body?:object,s:AbortSignal=active)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([s,AbortSignal.timeout(15000)])});
 const response=await post('/claim');if(response.status!==200){await response.body?.cancel();return response.status;}
 const run=(await response.json())?.run;
 if(!run||typeof run.id!=='string'||typeof run.leaseId!=='string'||!uuid.test(run.id)||!uuid.test(run.leaseId)||run.stage!=='preflight'||run.state!=='running')throw Error('Invalid production run');
 if(active.aborted)return 0;
 let lost=0; const renewal=new AbortController();
 const loop=(async()=>{try{while(!renewal.signal.aborted&&!active.aborted){await delay(renewEveryMs,undefined,{signal:AbortSignal.any([active,renewal.signal])});const result=await post(`/${run.id}/renew`,{leaseId:run.leaseId});await result.body?.cancel();if(result.status!==204){lost=result.status;work.abort();return;}}}catch{if(!renewal.signal.aborted&&!signal.aborted){lost=503;work.abort();}}})();
 try{
  const value=await ready(active);
  renewal.abort();await loop;
  if(lost||active.aborted)return lost;
  const result=await post(`/${run.id}/complete`,{leaseId:run.leaseId,ready:value===true});await result.body?.cancel();return result.status;
 }finally{renewal.abort();await loop;work.abort();}
}
