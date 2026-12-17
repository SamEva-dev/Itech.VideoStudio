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
