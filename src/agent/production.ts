const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function pollProduction(target:URL,key:string,signal:AbortSignal,ready:()=>boolean,send:typeof fetch=fetch):Promise<number>{
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/production-worker/');
 const post=(path:string,body?:object)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
 const response=await post('/claim');if(response.status!==200){await response.body?.cancel();return response.status;}
 const run=(await response.json())?.run;
 if(!run||typeof run.id!=='string'||typeof run.leaseId!=='string'||!uuid.test(run.id)||!uuid.test(run.leaseId)||run.stage!=='preflight'||run.state!=='running')throw Error('Invalid production run');
 if(signal.aborted)return 0;
 const result=await post(`/${run.id}/complete`,{leaseId:run.leaseId,ready:ready()});await result.body?.cancel();return result.status;
}
