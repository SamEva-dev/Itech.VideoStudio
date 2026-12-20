import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {uploadVerifiedCapture} from '../src/agent/capture-upload.mjs';
const id='11111111-1111-1111-1111-111111111111';
async function fixture(fn:any){const dir=await mkdtemp(join(tmpdir(),'ivs-upload-'));try{const clip=`step/segment-${id}.mp4`,bytes=Buffer.alloc(32,5);await mkdir(join(dir,'step'));await writeFile(join(dir,clip),bytes);const source={workspaceId:id,projectId:id,scenarioId:id,revision:1};const report={source,steps:[{stepId:id,clip,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}]};await fn({reportPath:join(dir,'report.json'),bundle:{scenario:{...source,id},steps:[{id}]},base:new URL('https://localhost/api/v1/production-worker/a/b'),runId:id,leaseId:id,key:'key',signal:new AbortController().signal,verify:async()=>report},report,bytes);}finally{await rm(dir,{recursive:true,force:true});}}
test('verified bytes sent with step and lease binding',()=>fixture(async(options:any,report:any,bytes:Buffer)=>{let calls=0;await uploadVerifiedCapture({...options,send:async(url:URL,init:any)=>{calls++;assert.ok(url.pathname.endsWith(`/segments/${id}`));assert.equal(url.searchParams.get('leaseId'),id);assert.deepEqual(init.body,bytes);assert.equal(init.redirect,'error');return Response.json({mediaId:id},{status:201});}});assert.equal(calls,1);}));
test('reject mismatched scenario before network',()=>fixture(async(options:any,report:any)=>{report.source.revision=2;await assert.rejects(uploadVerifiedCapture({...options,send:async()=>assert.fail()}),/SCOPE/);}));
test('reject modified file before network',()=>fixture(async(options:any,report:any)=>{report.steps[0].sha256='0'.repeat(64);await assert.rejects(uploadVerifiedCapture({...options,send:async()=>assert.fail()}),/HASH/);}));
test('conflict is not retried',()=>fixture(async(options:any)=>{let calls=0;await assert.rejects(uploadVerifiedCapture({...options,send:async()=>{calls++;return new Response(null,{status:409});}}),/REJECTED/);assert.equal(calls,1);}));
test('lost response retries the same step, lease and bytes',()=>fixture(async(options:any)=>{let calls=0;let previous='';await uploadVerifiedCapture({...options,send:async(url:URL,init:any)=>{calls++;const signature=String(url)+init.body.toString('hex');if(calls===1){previous=signature;throw Error('network');}assert.equal(signature,previous);return Response.json({mediaId:id},{status:200});}});assert.equal(calls,2);}));
test('acknowledged checkpoint is skipped only with identical verified proof',()=>fixture(async(options:any,report:any)=>{
 const uploaded=new Map<string,string>();let calls=0;
 const send=async()=>{calls++;return Response.json({mediaId:id},{status:201});};
 await uploadVerifiedCapture({...options,send,uploaded});assert.equal(calls,1);
 await uploadVerifiedCapture({...options,send,uploaded});assert.equal(calls,1);
 report.steps[0].sha256='0'.repeat(64);
 await assert.rejects(uploadVerifiedCapture({...options,send,uploaded}),/PROOF_CHANGED/);
 assert.equal(calls,1);
}));
test('truncated success response retries already reviewed immutable bytes without replaying capture',()=>fixture(async(options:any)=>{
 let calls=0;let signature='';const uploaded=new Map<string,string>();
 await uploadVerifiedCapture({...options,uploaded,send:async(url:URL,init:any)=>{const actual=String(url)+init.body.toString('hex');if(++calls===1){signature=actual;return new Response('{"mediaId":',{status:201});}assert.equal(actual,signature);return Response.json({mediaId:id},{status:200});}});
 assert.equal(calls,2);assert.ok(uploaded.has(id));
}));
test('parsed success without a valid ID is a permanent response error',()=>fixture(async(options:any)=>{
 let calls=0;await assert.rejects(uploadVerifiedCapture({...options,send:async()=>{calls++;return Response.json({mediaId:'invalid'},{status:201});}}),/CAPTURE_UPLOAD_RESPONSE/);assert.equal(calls,1);
}));
