// Browser smoke test with entirely intercepted synthetic content, no external requests.
import assert from 'node:assert/strict';
import {createPrivacyCapture} from '../src/core/privacy.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!=='https://capture-fixture.test')return route.abort();return route.fulfill({contentType:'text/html',body:u.pathname==='/child'?'<p>Private fixture</p>':'<input type="password" value="fixture"><iframe src="/child"></iframe><div style="animation: pulse 2s infinite">Demo</div><style>@keyframes pulse{to{opacity:.5}}</style>'});});
 const page=await context.newPage();await page.goto('https://capture-fixture.test/register');
 const session={activeId:()=> 'tab-1',page:()=>page,list:()=>[]};let count=0,reason;
 const c=createPrivacyCapture({session,approve:async()=>true,sink:async b=>{assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');count++;b.fill(0);}});
 c.setStage('public');await c.capture();c.close();assert.equal(count,1);
 const d=createPrivacyCapture({session,approve:async()=>{await page.reload();return true;},sink:async()=>{throw Error('unexpected sink');},onBlocked:x=>reason=x});
 d.setStage('public');await assert.rejects(d.capture());assert.equal(reason,'CAPTURE_MAIN_FRAME_NAVIGATED');d.close();
 console.log(JSON.stringify({status:'local-capture-smoke-passed',captures:count,reloadBlocked:true,publicationApproved:false}));
}finally{await browser.close();}
