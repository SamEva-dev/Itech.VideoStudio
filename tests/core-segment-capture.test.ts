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
test('navigation during review discards segment',()=>withRoot(async root=>{const f=fixture();await assert.rejects(captureSegment({...base,...f,outputRoot:root,review:()=>{f.p.emit('framenavigated',f.main);return true;}}),/SEGMENT_INVALIDATED/);assert.deepEqual(await readdir(root),[]);}));
test('rejected review leaves no files',()=>withRoot(async root=>{await assert.rejects(captureSegment({...base,...fixture(),outputRoot:root,review:()=>false}),/SEGMENT_REVIEW_REJECTED/);assert.deepEqual(await readdir(root),[]);}));
test('abort before capture',async()=>{const c=new AbortController();c.abort();await assert.rejects(captureSegment({...base,...fixture(),signal:c.signal}),/SEGMENT_CANCELLED/);});
test('encoding requires explicit approval',async()=>{await assert.rejects(encodeSegment({segment:{},approve:()=>true}),/SEGMENT_ENCODE_DENIED/);});
test('multiple frames retain mask per sample',()=>withRoot(async root=>{const f=fixture();let n=0;f.p.screenshot=async options=>{assert.ok(options.mask.includes('iframe'));assert.ok(options.mask.includes('input[type=password]'));n++;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(32)]);};const r=await captureSegment({...base,...f,fps:2,outputRoot:root});assert.equal(n,2);assert.equal(r.frames,2);}));
