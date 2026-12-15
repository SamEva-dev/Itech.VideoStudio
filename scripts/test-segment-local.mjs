// Synthetic browser fixture only; no application or credentials.
import assert from 'node:assert/strict';
import {captureSegment,encodeSegment} from '../src/core/segment-capture.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 const context=await browser.newContext({viewport:{width:640,height:360},serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin==='https://capture-fixture.test'?r.fulfill({contentType:'text/html',body:'<style>@keyframes move{to{transform:translateX(300px)}}div{width:80px;height:80px;background:blue;animation:move 2s linear infinite alternate}</style><div></div><input type="password" value="synthetic">'}):r.abort());
 const page=await context.newPage();await page.goto('https://capture-fixture.test/');
 const session={activeId:()=> 'tab-1',page:()=>page,list:()=>[]};
 const segment=await captureSegment({session,stage:'public',seconds:2,fps:3,approve:()=>true,review:frames=>{assert.equal(frames.length,6);return true;}});
 const video=await encodeSegment({segment,approve:()=>true});assert.equal(video.frames,60);
 console.log(JSON.stringify({status:'local-segment-smoke-passed',segment,video},null,2));
}finally{await browser.close();}
