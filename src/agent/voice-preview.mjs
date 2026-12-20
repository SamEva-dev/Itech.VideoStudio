import {withoutAgentSecrets} from '../core/child-environment.mjs';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {generatePreview,validateRequest} from '../../scripts/voice-preview-local.mjs';
export const MAX_PREVIEW_BYTES=8*1024*1024;
export function voiceRequest(request){const r=validateRequest({version:1,language:request?.language,voice:request?.voice,speed:request?.speed,text:request?.text});if(r.text.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(r.text))throw Error('VOICE_PREVIEW_INVALID');return r;}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
export function synthesize(jobs,signal){return new Promise((ok,fail)=>{
 const python=join(root,'.venv-tts',...(process.platform==='win32'?['Scripts','python.exe']:['bin','python']));
 const env={...withoutAgentSecrets(),PYTHONUTF8:'1'};
 const child=spawn(python,[join(root,'src/audio/voices_worker.py')],{stdio:['pipe','ignore','ignore'],windowsHide:true,signal,env});
 let failed=false;child.once('error',()=>{failed=true;});child.stdin.on('error',()=>{failed=true;});child.once('close',code=>code===0&&!failed?ok():fail(Error('VOICE_SYNTHESIS_FAILED')));child.stdin.end(JSON.stringify(jobs));
});}
export async function makeVoicePreview(request,signal,{generate=generatePreview,backend=synthesize}={}){
 const r=voiceRequest(request);const dir=await mkdtemp(join(tmpdir(),'ivs-voice-'));try{
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(240000)]);deadline.throwIfAborted();
 const output=await generate(r,{root:dir,backend:jobs=>backend(jobs,deadline)});deadline.throwIfAborted();
 const bytes=await readFile(output);if(bytes.length<44||bytes.length>MAX_PREVIEW_BYTES)throw Error('VOICE_SIZE');
 return {bytes,sha256:createHash('sha256').update(bytes).digest('hex')};
 }finally{await rm(dir,{recursive:true,force:true});}
}
