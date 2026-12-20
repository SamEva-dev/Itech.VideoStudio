import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticSmoke,diagnosticCommand} from '../src/agent/diagnostic-smoke.mjs';
const signal=new AbortController().signal;
const inventory={tools:['ffmpeg','ffprobe','playwright:package','kokoro-js:package'],ollamaModels:['test']};
test('smoke report distinguishes package presence from executed checks and bounded RAM',async()=>{
 const calls:string[][]=[];
 const result=await diagnosticSmoke(inventory,signal,{run:async(command,args)=>{calls.push([command,...args]);if(command==='ffprobe')return '{"streams":[{"codec_name":"h264","width":320,"height":180}]}';return command==='ffmpeg'?'':null;},memory:()=>[3*1048576,10*1048576]});
 assert.deepEqual(result,{ffmpeg:true,ffprobe:true,playwrightPackage:true,kokoroPackage:true,ollamaModelCount:1,browserLaunch:false,ttsRuntime:false,mediaEncode:true,availableMemoryMiB:3});
 assert.equal(calls.length,4);assert.ok(calls.every(c=>!c.join(' ').includes('https://')));
});
test('failed or inconsistent probe never becomes success; old inventory stays explicit',async()=>{
 const result=await diagnosticSmoke({...inventory,ollamaModels:null},signal,{run:async(command)=>command==='ffprobe'?'{"streams":[{"codec_name":"other","width":320,"height":180}]}':'',memory:()=>[99,1]});
 assert.equal(result.mediaEncode,false);assert.equal(result.ollamaModelCount,null);assert.equal(result.availableMemoryMiB,null);
 const absent=await diagnosticSmoke({tools:[],ollamaModels:[]},signal,{run:async()=>null});assert.equal(absent.browserLaunch,false);assert.equal(absent.mediaEncode,false);assert.equal(absent.ollamaModelCount,0);
});
test('abort before diagnostics prevents commands',async()=>{const c=new AbortController();c.abort();await assert.rejects(diagnosticSmoke(inventory,c.signal,{run:async()=>assert.fail()}));});
test('real FFmpeg/FFprobe smoke encodes locally and validates codec and dimensions',{timeout:40000},async t=>{
 if(await diagnosticCommand('ffmpeg',['-version'],{signal})===null||await diagnosticCommand('ffprobe',['-version'],{signal})===null){t.skip('FFmpeg unavailable');return;}
 const result=await diagnosticSmoke({tools:['ffmpeg','ffprobe'],ollamaModels:null},signal);assert.equal(result.mediaEncode,true);assert.equal(result.browserLaunch,false);
});
