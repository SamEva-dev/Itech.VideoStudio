import {withoutAgentSecrets} from '../core/child-environment.mjs';
import {execFile} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir,freemem,totalmem} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../..',import.meta.url));
// Fixed local commands only; no application URL, credentials, output, or downloads.
export function diagnosticCommand(command,args,{signal,timeout=15000}={}){
 const env=withoutAgentSecrets();env.HF_HUB_OFFLINE='1';env.TRANSFORMERS_OFFLINE='1';
 return new Promise(resolve=>execFile(command,args,{cwd:root,env,signal,timeout,windowsHide:true,maxBuffer:16384},(err,stdout)=>resolve(err?null:stdout)));
}
const browserScript="import {chromium} from 'playwright';const b=await chromium.launch({headless:true,timeout:10000});try{const p=await b.newPage();await p.setContent('<button>Test</button>');await p.getByRole('button',{name:'Test'}).click({timeout:3000});}finally{await b.close();}";
export async function diagnosticSmoke(inventory,signal,{run=diagnosticCommand,memory=()=>[freemem(),totalmem()]}={}){
 const tools=inventory.tools;
 const base={ffmpeg:tools.includes('ffmpeg'),ffprobe:tools.includes('ffprobe'),playwrightPackage:tools.includes('playwright:package'),kokoroPackage:tools.includes('kokoro-js:package'),ollamaModelCount:inventory.ollamaModels?.length??null};
 signal.throwIfAborted();
 const [browserLaunch,ttsRuntime,mediaEncode]=await Promise.all([
  base.playwrightPackage?run(process.execPath,['--input-type=module','-e',browserScript],{signal}).then(v=>v!==null):false,
  run(join(root,'.venv-tts',...(process.platform==='win32'?['Scripts','python.exe']:['bin','python'])),['-c','import kokoro; import numpy; import soundfile'],{signal}).then(v=>v!==null),
  (async()=>{if(!base.ffmpeg||!base.ffprobe)return false;const dir=await mkdtemp(join(tmpdir(),'ivs-diag-'));try{
   const output=join(dir,'probe.mp4');if(await run('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=black:s=320x180:r=30','-frames:v','3','-c:v','libx264','-pix_fmt','yuv420p','-threads','1',output],{signal})===null)return false;
   const result=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height','-of','json',output],{signal});
   try{const stream=JSON.parse(result).streams[0];return stream.codec_name==='h264'&&stream.width===320&&stream.height===180;}catch{return false;}
  }finally{await rm(dir,{recursive:true,force:true});}})()
 ]);
 signal.throwIfAborted();
 const [free,total]=memory();
 return {...base,browserLaunch,ttsRuntime,mediaEncode,availableMemoryMiB:Number.isFinite(free)&&Number.isFinite(total)&&free>=0&&free<=total?Math.min(1073741824,Math.floor(free/1048576)):null};
}
