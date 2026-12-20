import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRecorderPreview,publishRecorderFrame} from '../src/agent/recorder-preview.mjs';
function png(){const b=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(1920,16);b.writeUInt32BE(1080,20);return b;}
test('preview transport sends a correlation and masked frame only; network failure is nonfatal',async()=>{
 const calls:any[]=[];const signal=new AbortController().signal;
 const publish=createRecorderPreview({post:async(path:string,body:any)=>{calls.push({path,body});throw Error('offline');},runId:'run',leaseId:'lease',signal});
 const frame=png();await publish({state:'opened',frame});assert.equal(calls[0].path,'/run/recorder-preview');assert.deepEqual(calls[0].body,{leaseId:'lease',state:'opened',sceneId:null,actionIndex:null,frame:frame.toString('base64')});
 await publish({state:'private',sceneId:'scene',actionIndex:1});assert.equal(calls[1].body.frame,null);
 await publish({state:'opened',frame:Buffer.alloc(32)});assert.equal(calls.length,2);
});
test('real screenshot guard masks inputs and iframes, wipes frames, refuses origin/query/extra tabs',async()=>{
 let url='https://demo.test/connexion',count=1,screens=0,received:Buffer|undefined;
 const page=Object.assign(new EventEmitter(),{url:()=>url,locator:(s:string)=>s,screenshot:async(opts:any)=>{screens++;assert.ok(opts.mask.includes('iframe'));assert.ok(opts.mask.includes('input[type=password]'));return png();}});
 const session={activeId:()=> 't',list:()=>Array(count).fill({}),page:()=>page};
 const publish=async(r:any)=>{received=r.frame;assert.equal(r.frame.readUInt32BE(16),1920);};
 const args={session,tab:'t',origin:'https://demo.test',publish,state:'opened',signal:new AbortController().signal};
 await publishRecorderFrame(args);assert.equal(screens,1);assert.ok(received?.every(b=>b===0));
 url='https://id.test/login';await publishRecorderFrame(args);url='https://demo.test/connexion?token=x';await publishRecorderFrame(args);url='https://demo.test/connexion';count=2;await publishRecorderFrame(args);assert.equal(screens,1);
});

test('nonfatal preview diagnostics log status and bounded reason, never raw image or response',async()=>{
 const logs:string[]=[];let status=503;
 const publish=createRecorderPreview({post:async()=>new Response('secret raw response',{status}),runId:'run',leaseId:'lease',signal:new AbortController().signal,log:(s:string)=>logs.push(s)});
 await publish({state:'opened',frame:png()});await publish({state:'opened',frame:png()});
 status=200;await publish({state:'opened',frame:png()});status=413;await publish({state:'observed',frame:png()});
 await publish({state:'opened',frame:Buffer.alloc(32)});
 assert.deepEqual(logs,['Aperçu masqué · HTTP 503','Aperçu masqué · HTTP 413','Aperçu masqué · FRAME_INVALID_OR_TOO_LARGE']);
 const page=Object.assign(new EventEmitter(),{url:()=> 'https://demo.test/',locator:(s:string)=>s,screenshot:async()=>{throw Error('private token');}});
 await publishRecorderFrame({session:{activeId:()=> 't',list:()=>[{}],page:()=>page},tab:'t',origin:'https://demo.test',publish:async()=>assert.fail(),state:'opened',signal:new AbortController().signal,log:(s:string)=>logs.push(s)});
 assert.equal(logs.at(-1),'Aperçu masqué · CAPTURE_SCREENSHOT_FAILED');
});
