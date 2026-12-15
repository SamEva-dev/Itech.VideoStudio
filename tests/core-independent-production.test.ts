import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFixtureReport,fixtureFacts,prepareIndependent} from '../src/core/independent-production.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
function report(mode='standard'){return {version:1,status:'auth-stills-complete',mode,emailVerification:mode==='sso'?'required':'disabled',publicationApproved:false,capturePerformed:true,recordingPerformed:false,executionApproved:true,accountMayExist:true,privacyReviewed:false,events:['isolation','register','email','logout','login','session'].map(stage=>({stage,status:stage==='email'&&mode==='standard'?'skipped':'passed'})),frames:['register-empty','login-empty','authenticated-home'].map(id=>({id,file:id+'.png',kind:'still',reviewRequired:true}))};}
test('validates both independent workflows',()=>{assert.equal(validateFixtureReport(report()),'standard');assert.equal(validateFixtureReport(report('sso')),'sso');});
test('rejects altered report or unsafe path',()=>{const r=report();r.frames[0].file='../secret.png';assert.throws(()=>validateFixtureReport(r));assert.throws(()=>validateFixtureReport({...report(),publicationApproved:true}));});
test('facts distinguish simulated SSO from standard',()=>{assert.match(fixtureFacts('sso').scenes[1].facts.en,/simulated SSO/);assert.doesNotMatch(fixtureFacts('standard').scenes[1].facts.en,/SSO/);});
test('requires review before conversion or model',async()=>{const dir=await mkdtemp(join(tmpdir(),'fixture-test-'));try{const r=report();await writeFile(join(dir,'report.json'),JSON.stringify(r));for(const f of r.frames)await writeFile(join(dir,f.file),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(24)]));await assert.rejects(prepareIndependent({source:dir,approve:()=>false,convert:()=>{throw Error('unexpected');}}),/FIXTURE_REVIEW_REQUIRED/);}finally{await rm(dir,{recursive:true,force:true});}});
