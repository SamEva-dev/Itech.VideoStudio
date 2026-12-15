import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createPrivacyCapture,privacyEvent} from '../src/core/privacy.mjs';
function fixture(){const p=Object.assign(new EventEmitter(),{url:()=> 'https://demo.test/home',locator:(s)=>s,screenshot:async(o)=>{opts=o;return Buffer.from('fake-png');}});let opts; const saved=[];const session={activeId:()=> 'tab-1',page:()=>p,list:()=>[]};const config={session,approve:async()=>true,sink:async(b,m)=>saved.push([b,m])};return {p,config,saved,opts:()=>opts};}
test('blocks by default and sensitive stages',async()=>{const f=fixture(),c=createPrivacyCapture(f.config);await assert.rejects(c.capture());for(const stage of ['register','email','login','mfa','unknown']){c.setStage(stage);await assert.rejects(c.capture());}assert.equal(f.saved.length,0);});
test('approved frame uses masks and no URL metadata',async()=>{const f=fixture(),c=createPrivacyCapture({...f.config,extraMasks:['#name']});c.setStage('demo-content');await c.capture();assert.ok(f.opts().mask.includes('input[type=password]'));assert.ok(f.opts().mask.includes('iframe'));assert.ok(f.opts().mask.includes('#name'));assert.deepEqual(f.saved[0][1],{index:1});assert.equal(c.summary().publicationApproved,false);});
test('rejects URL containing query or fragment',async()=>{const f=fixture();f.p.url=()=> 'https://demo.test/home?token=secret';const c=createPrivacyCapture(f.config);c.setStage('public');await assert.rejects(c.capture(),/CAPTURE_BLOCKED/);assert.equal(f.saved.length,0);});
test('refused approval does not capture',async()=>{const f=fixture(),c=createPrivacyCapture({...f.config,approve:async()=>false});c.setStage('public');await assert.rejects(c.capture());assert.equal(f.opts(),undefined);});
test('navigation during screenshot discards buffer',async()=>{const f=fixture();const b=Buffer.from('secret');f.p.screenshot=async()=>{f.p.emit('framenavigated');return b;};const c=createPrivacyCapture(f.config);c.setStage('public');await assert.rejects(c.capture());assert.equal(f.saved.length,0);assert.ok(b.every(x=>x===0));});
test('suspension during approval invalidates frame',async()=>{const f=fixture();const c=createPrivacyCapture({...f.config,approve:async()=>{c.suspend();return true;}});c.setStage('public');await assert.rejects(c.capture());assert.equal(f.saved.length,0);});
test('errors do not expose secrets',async()=>{const f=fixture();f.p.screenshot=async()=>{throw Error('password=secret');};const c=createPrivacyCapture(f.config);c.setStage('public');await assert.rejects(c.capture(),{message:'CAPTURE_BLOCKED'});assert.deepEqual(privacyEvent('secret','token'),{stage:'unknown',status:'blocked'});});
test('closed capture cannot restart',async()=>{const f=fixture(),c=createPrivacyCapture(f.config);c.close();assert.throws(()=>c.setStage('public'));await assert.rejects(c.capture());});
test('masked child frame navigation during review does not invalidate main page',async()=>{const f=fixture(),main={},child={};f.p.mainFrame=()=>main;const c=createPrivacyCapture({...f.config,approve:async()=>{f.p.emit('framenavigated',child);return true;}});c.setStage('public');await c.capture();assert.equal(f.saved.length,1);assert.ok(f.opts().mask.includes('iframe'));});
test('main frame reload at same URL still invalidates approval',async()=>{const f=fixture(),main={};f.p.mainFrame=()=>main;const c=createPrivacyCapture({...f.config,approve:async()=>{f.p.emit('framenavigated',main);return true;}});c.setStage('public');await assert.rejects(c.capture());assert.equal(f.saved.length,0);});
test('masked child navigation during screenshot preserves capture; main navigation does not',async()=>{const f=fixture(),main={},child={};f.p.mainFrame=()=>main;f.p.screenshot=async()=>{f.p.emit('framenavigated',child);return Buffer.from('fake-png');};const c=createPrivacyCapture(f.config);c.setStage('public');await c.capture();assert.equal(f.saved.length,1);f.p.screenshot=async()=>{f.p.emit('framenavigated',main);return Buffer.from('fake-png');};await assert.rejects(c.capture());assert.equal(f.saved.length,1);});

test('capture diagnostics distinguish main navigation, tab, state, closure and session',async()=>{
 for(const [code,mutate] of [
 ['CAPTURE_MAIN_FRAME_NAVIGATED',(f,c)=>f.p.emit('framenavigated')],
 ['CAPTURE_TAB_CHANGED',(f,c)=>{f.config.session.activeId=()=> 'tab-2';}],
 ['CAPTURE_STATE_CHANGED',(f,c)=>c.suspend()],
 ['CAPTURE_PAGE_CLOSED',(f,c)=>f.p.emit('close')],
 ['CAPTURE_SESSION_INVALID',(f,c)=>{f.config.session.list=()=>{throw Error('private URL');};}],
 ['CAPTURE_URL_CHANGED',(f,c)=>{f.p.url=()=> 'https://demo.test/other';}]
 ]){const f=fixture();let reason;const c=createPrivacyCapture({...f.config,onBlocked:x=>reason=x,approve:async()=>{mutate(f,c);return true;}});c.setStage('public');await assert.rejects(c.capture());assert.equal(reason,code);assert.equal(f.saved.length,0);}
});
test('capture does not force completion of CSS animations',async()=>{const f=fixture(),c=createPrivacyCapture(f.config);c.setStage('public');await c.capture();assert.equal(f.opts().animations,'allow');});
test('masks generic form fields and opaque media by default',async()=>{const f=fixture(),c=createPrivacyCapture(f.config);c.setStage('public');await c.capture();for(const selector of ['input:not([type=button]):not([type=submit]):not([type=reset])','textarea','select','[contenteditable]:not([contenteditable="false"])','canvas','video','object','embed'])assert.ok(f.opts().mask.includes(selector));});
