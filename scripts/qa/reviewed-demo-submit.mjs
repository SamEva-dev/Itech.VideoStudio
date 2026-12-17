// Local isolated browser smoke test. No customer app or external requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createOriginPolicy,createNavigationSession} from '../../src/core/navigation.mjs';
import {executeTourInteraction} from '../../src/core/tour-interactions.mjs';
const {chromium}=await import(process.env.IVS_TEST_PLAYWRIGHT_MODULE||'playwright');
let submissions=0,lastBody="";
const server=createServer((req,res)=>{
 if(req.method==='POST'&&req.url==='/result'){
  let body='';req.on('data',data=>{body+=data});req.on('end',()=>{submissions++;lastBody=body;res.writeHead(200,{'Content-Type':'text/html'});res.end('<h1>Demo result</h1>');});return;
 }
 const variant=req.url.slice(1);
 const marker=variant==='unmarked'?'':'data-ivs-demo-submit="true"';
 const extra=variant==='hidden'?'<input type="hidden" name="token" value="test-token">':'';
 const field=variant==='password'?'<input type="password" name="password" value="Demo test" data-ivs-demo="true">':'<input type="text" name="title" data-testid="title" data-ivs-demo="true" maxlength="40" required>';
 const action=variant==='external'?'https://example.invalid/submit':'/result';
 res.writeHead(200,{'Content-Type':'text/html'});res.end(`<form method="post" action="${action}" ${marker}>${field}${extra}<button type="submit" data-testid="save" data-ivs-demo-submit="true">Save demo</button></form>`);
});
server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}`;
let browser,session;
try{
 browser=await chromium.launch({headless:true,...(process.env.IVS_TEST_CHROMIUM?{executablePath:process.env.IVS_TEST_CHROMIUM}:{})});
 session=await createNavigationSession(browser,{origins:[origin],allowLoopbackHttp:true});const tab=await session.open();
 const policy=createOriginPolicy([origin],{allowLoopbackHttp:true});
 const run=step=>executeTourInteraction({session,tab,step:{timeoutSeconds:5,...step},policy});
 const fill={action:'fill-demo',target:'testid:title'},submit={action:'submit-demo',target:'testid:save',expectedUrl:origin+'/result'};
 await session.navigate(tab,origin+'/ok');await run(fill);await run(submit);assert.equal(session.page(tab).url(),origin+'/result');assert.equal(submissions,1);assert.equal(lastBody,'title=Demo+test');console.log('PASS real Chromium: approved demo POST once and expected navigation');
 for(const v of ['unmarked','hidden','external','password','empty']){
  await session.navigate(tab,origin+'/'+v);if(!['password','empty'].includes(v))await run(fill);
  await assert.rejects(run(submit),/TOUR_TARGET_UNSUPPORTED/);assert.equal(submissions,1);console.log('PASS real Chromium: refused '+v);
 }
 await session.navigate(tab,origin+'/ok');await run(fill);await assert.rejects(run({...submit,action:'click'}),/TOUR_TARGET_UNSUPPORTED/);assert.equal(submissions,1);console.log('PASS real Chromium: ordinary click cannot submit form');
}finally{await session?.close();await browser?.close();server.close();await once(server,'close');}
