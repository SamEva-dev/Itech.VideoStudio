import assert from 'node:assert/strict';
import {startFixture,fixtureProfiles} from '../examples/core/independent-fixture.mjs';
import {runCapturedAuthWorkflow} from '../src/core/auth-capture.mjs';
import {createEmailAdapter} from '../src/core/email-verification.mjs';
const {chromium}=await import('playwright');
const f=await startFixture();let browser;
try{browser=await chromium.launch({headless:true});const results=[];
 for(const [mode,email] of [['standard',false],['sso',true]]){
 f.reset(mode,email);const p=fixtureProfiles(f,mode,email);
 const emailAdapter=createEmailAdapter(p.email,{assist:async(_, {session,mailboxTab})=>{assert.equal(session.list().length,2);await session.page(mailboxTab).getByRole('button',{name:'Confirm demo email'}).click();await session.page(mailboxTab).locator('[data-testid="verified"]').waitFor();return true;}});
 const r=await runCapturedAuthWorkflow(browser,p.auth,{approve:()=>true,reviewFrame:()=>true,emailAdapter,outputRoot:'output/core/independent-fixture',assist:async(id,{session,tab})=>{const page=session.page(tab);const labels={register:'Create synthetic account',logout:'Sign out',standard:'Standard demo login',sso:'Approve demo SSO'};await page.getByRole('button',{name:labels[id]}).click();return true;}});
 assert.equal(r.status,'auth-stills-complete',JSON.stringify(r.diagnostic??{}));assert.equal(r.frames.length,3);assert.deepEqual(f.state(),{created:true,verified:true,logged:true,registrations:1});results.push({mode,email,frames:r.frames.length,dir:r.dir,registrations:1});}
 console.log(JSON.stringify({status:'independent-auth-smoke-passed',results,publicationApproved:false},null,2));
}finally{if(browser)await browser.close();await f.close();}
