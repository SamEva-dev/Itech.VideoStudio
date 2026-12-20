import {withoutAgentSecrets} from '../core/child-environment.mjs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {mkdtemp,readFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export async function reviewedNarration(bundle,signal,runId,env=process.env){
 if(!guid.test(runId)||!env.IVS_NARRATION_INPUT_ROOT||!process.stdin.isTTY||!process.stdout.isTTY||signal.aborted)return Promise.resolve(false);
 const childEnv=withoutAgentSecrets(env);
 const auto=env.IVS_NARRATION_UPLOAD_ENABLED==='1';
 const temp=await mkdtemp(join(tmpdir(),'ivs-narration-'));const marker=join(temp,'result.json');
 try{const ok=await new Promise(resolveResult=>{
  const child=spawn(process.execPath,['--experimental-strip-types',fileURLToPath(new URL('../../scripts/agent-narration.mjs',import.meta.url)),resolve(env.IVS_NARRATION_INPUT_ROOT,runId+'.json'),JSON.stringify(bundle),marker],{stdio:'inherit',env:childEnv,signal,windowsHide:false});
  child.once('error',()=>resolveResult(false));child.once('close',code=>resolveResult(code===0&&!signal.aborted));
 });
 if(!ok||signal.aborted)return false;
 if(!auto)return true;
 const result=JSON.parse(await readFile(marker,'utf8'));return await realpath(result.dir);
 }finally{await rm(temp,{recursive:true,force:true});}
}
