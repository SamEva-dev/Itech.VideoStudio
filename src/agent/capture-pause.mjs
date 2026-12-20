// Cooperative pause at safe boundaries; no interruption or replay of in-flight actions.
import {setTimeout as delay} from 'node:timers/promises';
export function createCapturePauseGate({post,runId,leaseId,signal,wait=ms=>delay(ms,undefined,{signal}),now=()=>Date.now(),maxPauseMs=300000}){
 return async(onPaused)=>{
  const started=now();
  for(;;){
   signal.throwIfAborted();
   if(now()-started>=maxPauseMs)throw Error('FUNCTIONAL_PAUSE_TIMEOUT');
   let response;
   try{response=await post('/'+runId+'/capture-pause-gate',{leaseId});}
   catch(e){signal.throwIfAborted();throw Error('FUNCTIONAL_PAUSE_FAILED');}
   if(response.status===429){const retry=Number(response.headers.get('Retry-After')??'3');await response.body?.cancel();await wait(Math.max(3000,Math.min(15000,Number.isFinite(retry)?retry*1000:3000)));continue;}
   if(response.status!==200){await response.body?.cancel();throw Error('FUNCTIONAL_PAUSE_FAILED');}
   let state;try{state=(await response.json())?.captureBundle?.state;}catch{throw Error('FUNCTIONAL_PAUSE_FAILED');}
   signal.throwIfAborted();
   if(state==='running')return;
   if(state!=='paused')throw Error('FUNCTIONAL_PAUSE_FAILED');
   if(typeof onPaused==='function'){
    const exchange=async update=>{
     signal.throwIfAborted();
     if(now()-started>=maxPauseMs)throw Error('FUNCTIONAL_PAUSE_TIMEOUT');
     // Keep the frame rate within the existing per-agent preview quota.
     await wait(update.ackId?250:update.ruleIndices!==undefined?2500:3000);
     for(;;){
      signal.throwIfAborted();if(now()-started>=maxPauseMs)throw Error('FUNCTIONAL_PAUSE_TIMEOUT');
      const response=await post('/'+runId+'/takeover-exchange',{leaseId,update},AbortSignal.any([signal,AbortSignal.timeout(12000)]));
      if(response.status===429){const retry=Number(response.headers.get('Retry-After')??'3');await response.body?.cancel();await wait(Math.max(3000,Math.min(15000,Number.isFinite(retry)?retry*1000:3000)));continue;}
      if(response.status!==200){await response.body?.cancel();throw Error('FUNCTIONAL_PAUSE_FAILED');}
      const reply=(await response.json())?.captureBundle;
      if(!['paused','running'].includes(reply?.state))throw Error('FUNCTIONAL_PAUSE_FAILED');
      return reply;
     }
    };
    await onPaused(exchange);return;
   }
   await wait(3000);
  }
 };
}
