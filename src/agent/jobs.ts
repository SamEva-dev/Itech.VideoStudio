const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export type Diagnostic = {ffmpeg:boolean;ffprobe:boolean;playwrightPackage:boolean;kokoroPackage:boolean;ollamaModelCount:number|null};
export async function pollJob(target:URL,key:string,signal:AbortSignal,diagnostic:()=>Promise<Diagnostic>,send:typeof fetch=fetch,log:(message:string)=>void=console.log):Promise<number>{
 const base=new URL(target);base.pathname=base.pathname.replace('/agent-heartbeat/','/agent-jobs/');
 const post=(path:string,body?:object)=>send(new URL(base.pathname+path,base),{method:'POST',headers:{'X-Agent-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
 const response=await post('/claim');
 if(response.status!==200){await response.body?.cancel();return response.status;}
 const data=await response.json();const job=data?.job;
 if(!job||typeof job.id!=='string'||typeof job.leaseId!=='string'||!uuid.test(job.id)||!uuid.test(job.leaseId)||job.kind!=='diagnostic'||job.state!=='running')throw Error('Invalid job');
 if(signal.aborted)return 0;
 let success=false;let report:Diagnostic|null=null;
 try{report=await diagnostic();success=true;}catch{/* no untrusted error or secrets in logs */}
 if(signal.aborted)return 0;
 const result=await post(`/${job.id}/complete`,{leaseId:job.leaseId,success,diagnostic:report});await result.body?.cancel();
 log(result.status===204?(success?'Diagnostic terminé':'Diagnostic échoué'):`Rapport diagnostic HTTP ${result.status}`);
 return result.status;
}
