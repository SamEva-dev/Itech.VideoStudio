import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureSegment,encodeSegment} from '../src/core/segment-capture.mjs';
function fixture(){const p:any=new EventEmitter();const main={};p.mainFrame=()=>main;p.url=()=> 'https://fixture.test/';p.isClosed=()=>false;p.locator=(s:string)=>s;p.screenshot=async()=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(32)]);const session={activeId:()=> 'tab-1',page:()=>p,list:()=>[]};return {p,main,session};}
async function withRoot(fn:(root:string)=>Promise<void>){const root=await mkdtemp(join(tmpdir(),'ivs-seg-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const base={stage:'public',seconds:1,fps:1,approve:()=>true,review:()=>true};
test('segment reviewed before persistence',()=>withRoot(async root=>{const f=fixture();let reviewed=false;const r=await captureSegment({...base,...f,outputRoot:root,review:async frames=>{assert.equal(frames.length,1);assert.deepEqual(await readdir(root),[]);reviewed=true;return true;}});assert.ok(reviewed);assert.equal(r.frames,1);assert.equal(r.publicationApproved,false);assert.equal((await readdir(r.dir)).length,2);assert.equal(f.p.listenerCount('framenavigated'),0);}));
test('sensitive stage denied',async()=>{await assert.rejects(captureSegment({...base,...fixture(),stage:'register'}),/SEGMENT_CONFIG_INVALID/);});
test('approval refused without screenshot',()=>withRoot(async root=>{const f=fixture();f.p.screenshot=()=>{throw Error('unexpected');};await assert.rejects(captureSegment({...base,...f,outputRoot:root,approve:()=>false}),/SEGMENT_NOT_APPROVED/);assert.deepEqual(await readdir(root),[]);}));
test('navigation during review discards segment',()=>withRoot(async root=>{const f=fixture();await assert.rejects(captureSegment({...base,...f,outputRoot:root,review:()=>{f.p.emit('framenavigated',f.main);return true;}}),/CAPTURE_MAIN_FRAME_NAVIGATED/);assert.deepEqual(await readdir(root),[]);}));
test('rejected review leaves no files',()=>withRoot(async root=>{await assert.rejects(captureSegment({...base,...fixture(),outputRoot:root,review:()=>false}),/SEGMENT_REVIEW_REJECTED/);assert.deepEqual(await readdir(root),[]);}));
test('abort before capture',async()=>{const c=new AbortController();c.abort();await assert.rejects(captureSegment({...base,...fixture(),signal:c.signal}),/SEGMENT_CANCELLED/);});
test('encoding requires explicit approval',async()=>{await assert.rejects(encodeSegment({segment:{},approve:()=>true}),/SEGMENT_ENCODE_DENIED/);});
test('multiple frames retain mask per sample',()=>withRoot(async root=>{const f=fixture();let n=0;f.p.screenshot=async options=>{assert.ok(options.mask.includes('iframe'));assert.ok(options.mask.includes('input[type=password]'));n++;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(32)]);};const r=await captureSegment({...base,...f,fps:2,outputRoot:root});assert.equal(n,2);assert.equal(r.frames,2);}));

test('bound segment refuses a page that changed before capture starts',()=>withRoot(async root=>{const f=fixture();f.p.screenshot=()=>{throw Error('must not capture');};f.session.list=()=>[{}];await assert.rejects(captureSegment({...base,...f,expectedUrl:'https://fixture.test/expected',expectedTab:'tab-1',outputRoot:root}),/SEGMENT_BINDING_MISMATCH/);assert.deepEqual(await readdir(root),[]);}));

test('review errors expose only a bounded phase code and do not persist frames',()=>withRoot(async root=>{const f=fixture();await assert.rejects(captureSegment({...base,...f,outputRoot:root,review:()=>{throw Error('private data https://fixture.test/?token=secret');}}),{message:'SEGMENT_REVIEW_FAILED'});assert.deepEqual(await readdir(root),[]);}));
test('specific review display error survives segment boundary',()=>withRoot(async root=>{await assert.rejects(captureSegment({...base,...fixture(),outputRoot:root,review:()=>{throw Error('SEGMENT_REVIEW_DISPLAY_FAILED');}}),{message:'SEGMENT_REVIEW_DISPLAY_FAILED'});assert.deepEqual(await readdir(root),[]);}));
test('invalid storage path is diagnosed without exposing path',()=>withRoot(async root=>{const {writeFile}=await import('node:fs/promises');const file=join(root,'not-a-directory');await writeFile(file,'fixture');await assert.rejects(captureSegment({...base,...fixture(),outputRoot:join(file,'child')}),{message:'SEGMENT_STORAGE_PATH_INVALID'});assert.deepEqual(await readdir(root),['not-a-directory']);}));
test('navigation denial during approval preserves safe code',()=>withRoot(async root=>{const f=fixture();await assert.rejects(captureSegment({...base,...f,outputRoot:root,approve:()=>{throw Error('NAVIGATION_BLOCKED');}}),{message:'NAVIGATION_BLOCKED'});assert.deepEqual(await readdir(root),[]);}));
test('screenshot errors are sanitized',()=>withRoot(async root=>{const f=fixture();f.p.screenshot=async()=>{throw Error('private screenshot error');};await assert.rejects(captureSegment({...base,...f,outputRoot:root}),{message:'CAPTURE_SCREENSHOT_FAILED'});assert.deepEqual(await readdir(root),[]);}));

test('same URL startup reload resets stability window before fresh approval',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{}];let approved=false,reloadedAt=0;
 const timer=setTimeout(()=>{reloadedAt=performance.now();f.p.emit('framenavigated',f.main);},150);
 try{const r=await captureSegment({...base,...f,expectedUrl:f.p.url(),expectedTab:'tab-1',outputRoot:root,approve:()=>{assert.ok(reloadedAt>0);assert.ok(performance.now()-reloadedAt>=1490);approved=true;return true;}});assert.ok(approved);assert.equal(r.frames,1);}finally{clearTimeout(timer);}
}));
test('same URL reload during approval still invalidates without screenshot',()=>withRoot(async root=>{
 const f=fixture();let shots=0;f.p.screenshot=async()=>{shots++;return Buffer.alloc(32);};
 await assert.rejects(captureSegment({...base,...f,outputRoot:root,approve:()=>{f.p.emit('framenavigated',f.main);return true;}}),{message:'CAPTURE_MAIN_FRAME_NAVIGATED'});assert.equal(shots,0);assert.deepEqual(await readdir(root),[]);
}));
test('different URL and closed page expose distinct safe reasons',()=>withRoot(async root=>{
 for(const [code,mutate] of [['CAPTURE_URL_CHANGED',f=>{f.p.url=()=> 'https://fixture.test/changed';}],['CAPTURE_PAGE_CLOSED',f=>{f.p.emit('close');}],['CAPTURE_TAB_CHANGED',f=>{f.session.activeId=()=> 'tab-2';}]]){
  const f=fixture();await assert.rejects(captureSegment({...base,...f,outputRoot:root,approve:()=>{mutate(f);return true;}}),{message:code});assert.deepEqual(await readdir(root),[]);
 }
}));
test('unexpected additional tab is not accepted for a bound capture',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{},{}];await assert.rejects(captureSegment({...base,...f,expectedUrl:f.p.url(),expectedTab:'tab-1',outputRoot:root}),{message:'SEGMENT_TAB_COUNT_CHANGED'});assert.deepEqual(await readdir(root),[]);
}));
test('main frame reload during screenshot wipes image and reports cause',()=>withRoot(async root=>{
 const f=fixture();const b=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(32)]);f.p.screenshot=async()=>{f.p.emit('framenavigated',f.main);return b;};
 await assert.rejects(captureSegment({...base,...f,outputRoot:root}),{message:'CAPTURE_MAIN_FRAME_NAVIGATED'});assert.ok(b.every(x=>x===0));assert.deepEqual(await readdir(root),[]);
}));

test('functional layout stabilization waits before approval and rechecks after approval',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{}];let probes=0,after=false,postProbes=0,shots=0;
 f.p.evaluate=async()=>{probes++;if(after){postProbes++;return postProbes<3?'changed-'+postProbes:'final';}return probes<4?'loading-'+probes:'stable';};
 const screenshot=f.p.screenshot;f.p.screenshot=async()=>{shots++;assert.ok(postProbes>=5);return screenshot();};
 const r=await captureSegment({...base,...f,expectedUrl:f.p.url(),expectedTab:'tab-1',settleLayout:true,outputRoot:root,approve:()=>{assert.ok(probes>=5);assert.equal(shots,0);after=true;return true;}});
 assert.equal(r.frames,1);assert.equal(shots,1);
}));
test('layout stabilization keeps URL binding and cancels without recording',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{}];let shots=0;f.p.screenshot=async()=>{shots++;return Buffer.alloc(32);};f.p.evaluate=async()=>{f.p.url=()=> 'https://fixture.test/changed';return 'geometry';};
 await assert.rejects(captureSegment({...base,...f,expectedUrl:'https://fixture.test/',expectedTab:'tab-1',settleLayout:true,outputRoot:root}),/CAPTURE_URL_CHANGED/);
 assert.equal(shots,0);assert.deepEqual(await readdir(root),[]);
}));
test('layout stability requires a bound page',async()=>{
 await assert.rejects(captureSegment({...base,...fixture(),settleLayout:true}),/SEGMENT_CONFIG_INVALID/);
});

test('slow masked stills are accepted only in the functional sampled-state mode, with real acquisition timestamps',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{}];f.p.evaluate=async()=> 'stable';
 let shots=0;const screenshot=f.p.screenshot;
 f.p.screenshot=async options=>{shots++;assert.ok(options.mask.includes('iframe'));assert.ok(options.mask.includes('input[type=password]'));await new Promise(r=>setTimeout(r,850));return screenshot();};
 const config={...base,...f,stage:'demo-content',seconds:2,fps:2,expectedUrl:f.p.url(),expectedTab:'tab-1',settleLayout:true,outputRoot:root};
 await assert.rejects(captureSegment(config),/SEGMENT_CAPTURE_TOO_SLOW/);
 assert.deepEqual(await readdir(root),[]);
 shots=0;let reviewed=false;
 const r=await captureSegment({...config,sampleStableState:true,review:frames=>{assert.equal(shots,4);assert.equal(frames.length,4);reviewed=true;return true;}});
 assert.ok(reviewed);assert.equal(r.frames,4);assert.equal(r.durationSeconds,2);assert.equal(r.acquisitionMode,'sampled-state');assert.ok(r.acquisitionDurationMs>=3200);
 assert.ok(r.timestampsMs[3]>2200);
}));
test('sampled-state mode still rejects navigation and cannot be used for unbound or public recording',()=>withRoot(async root=>{
 const f=fixture();f.session.list=()=>[{}];f.p.evaluate=async()=> 'stable';let reviews=0;
 const config={...base,...f,stage:'demo-content',seconds:2,fps:2,expectedUrl:f.p.url(),expectedTab:'tab-1',settleLayout:true,sampleStableState:true,outputRoot:root,review:()=>{reviews++;return true;}};
 await assert.rejects(captureSegment({...config,stage:'public'}),/SEGMENT_CONFIG_INVALID/);
 await assert.rejects(captureSegment({...config,expectedTab:undefined,expectedUrl:undefined}),/SEGMENT_CONFIG_INVALID/);
 const screenshot=f.p.screenshot;f.p.screenshot=async()=>{f.p.emit('framenavigated',f.main);return screenshot();};
 await assert.rejects(captureSegment(config),/CAPTURE_MAIN_FRAME_NAVIGATED/);assert.equal(reviews,0);assert.deepEqual(await readdir(root),[]);
}));
test('protected pre-frame check aborts before acquiring a subsequent frame, no review or persistence',()=>withRoot(async root=>{
 const f=fixture();let checks=0,shots=0,reviews=0;
 const screenshot=f.p.screenshot;
 f.p.screenshot=async options=>{shots++;return screenshot(options);};
 await assert.rejects(captureSegment({...base,...f,fps:2,outputRoot:root,beforeFrame:()=>{if(++checks===2)throw Error('private value');},review:()=>{reviews++;return true;}}),{message:'SEGMENT_CAPTURE_FAILED'});
 assert.equal(shots,1);assert.equal(checks,2);assert.equal(reviews,0);assert.deepEqual(await readdir(root),[]);
}));

function dynamicFixture(root:string){
 const f=fixture();f.session.list=()=>[{}];f.p.evaluate=async()=> 'stable';
 return {f,config:{...base,...f,stage:'demo-content',seconds:2,fps:2,expectedUrl:f.p.url(),expectedTab:'tab-1',settleLayout:true,outputRoot:root}};
}
test('dynamic segment samples before and after exactly one approved action, then reviews before storage',()=>withRoot(async root=>{
 const {f,config}=dynamicFixture(root);let actions=0;const states:number[]=[];const screenshot=f.p.screenshot;
 f.p.screenshot=async options=>{states.push(actions);assert.ok(options.mask.includes('input[type=password]'));return screenshot(options);};
 const r=await captureSegment({...config,duringCapture:async()=>{actions++;},review:async frames=>{assert.equal(frames.length,4);assert.deepEqual(await readdir(root),[]);return true;}});
 assert.deepEqual(states,[0,1,1,1]);assert.equal(actions,1);assert.equal(r.acquisitionMode,'dynamic-action');assert.equal(r.durationSeconds,2);
}));
test('dynamic action does not execute after refused acquisition',()=>withRoot(async root=>{
 const {config}=dynamicFixture(root);let actions=0;
 await assert.rejects(captureSegment({...config,approve:()=>false,duringCapture:()=>{actions++;}}),/SEGMENT_NOT_APPROVED/);
 assert.equal(actions,0);assert.deepEqual(await readdir(root),[]);
}));
test('navigation while clicking discards all frames and never replays action',()=>withRoot(async root=>{
 const {f,config}=dynamicFixture(root);let actions=0,reviews=0;
 await assert.rejects(captureSegment({...config,duringCapture:()=>{actions++;f.p.emit('framenavigated',f.main);},review:()=>{reviews++;return true;}}),/CAPTURE_MAIN_FRAME_NAVIGATED/);
 assert.equal(actions,1);assert.equal(reviews,0);assert.deepEqual(await readdir(root),[]);
}));
test('dynamic action cannot be used with stable-state or public capture',async()=>{
 const {config}=dynamicFixture('unused');const duringCapture=()=>{throw Error('must not run');};
 await assert.rejects(captureSegment({...config,stage:'public',duringCapture}),/SEGMENT_CONFIG_INVALID/);
 await assert.rejects(captureSegment({...config,sampleStableState:true,duringCapture}),/SEGMENT_CONFIG_INVALID/);
});

test('real FFmpeg encoding of reviewed before/after samples yields 1080p30 and the actual change of state',{timeout:30000},()=>withRoot(async root=>{
 const {execFileSync}=await import('node:child_process');const {f,config}=dynamicFixture(root);let clicked=false;
 const image=(color:string)=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+color+':s=320x180','-frames:v','1','-c:v','png','-threads','1','-f','image2pipe','pipe:1']);
 const before=image('red'),after=image('blue');f.p.screenshot=async()=>Buffer.from(clicked?after:before);
 const segment=await captureSegment({...config,duringCapture:()=>{clicked=true;}});
 const result=await encodeSegment({segment,approve:()=>true});
 assert.equal(result.frames,60);assert.equal(result.durationSeconds,2);assert.equal(result.publicationApproved,false);
 const pixel=(time:string)=>execFileSync('ffmpeg',['-v','error','-ss',time,'-i',result.file,'-frames:v','1','-vf','crop=2:2:960:540,format=rgb24','-an','-f','rawvideo','-threads','1','pipe:1']);
 const pre=pixel('0.1'),post=pixel('1.2');assert.ok(pre[0]>180&&pre[2]<70);assert.ok(post[2]>180&&post[0]<70);
}));
