import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs,validateCliProfile,doctor,listJobs,summarize} from '../src/core/production-cli.mjs';
import {createJob} from '../src/core/jobs.mjs';
const id='12345678-1234-4123-8123-123456789abc';
const profile=()=>({version:1,publicationApproved:false,scenarioId:'vid-auth-001',authProfile:{environment:'isolated-test',mode:'sso',emailVerification:'disabled',origins:['https://app.example.test'],urls:{register:'https://app.example.test/register',login:'https://app.example.test/login',protected:'https://app.example.test/home'},markers:{registrationSuccess:'#ok',loginForm:'#login',protectedMarker:'#home',ssoButton:'#sso'}},voiceProfile:{fr:{voice:'ff_siwis',speed:1},en:{voice:'af_heart',speed:1}}});
test('CLI exact command arity and UUID',()=>{assert.equal(parseArgs(['resume',id,'profile.json']).profile,'profile.json');assert.throws(()=>parseArgs(['run','profile.json','--yes']));assert.throws(()=>parseArgs(['inspect','../x']));assert.throws(()=>parseArgs(['unknown']));});
test('CLI rejects publication and unsafe profile',()=>{assert.equal(validateCliProfile(profile()).scenarioId,'vid-auth-001');assert.throws(()=>validateCliProfile({...profile(),publicationApproved:true}));const p=profile();p.authProfile.urls.login+='?token=x';assert.throws(()=>validateCliProfile(p));});
test('CLI rejects unexpected top-level fields',()=>assert.throws(()=>validateCliProfile({...profile(),password:'fake'})));
test('doctor reports dependency failure without raw errors',async()=>{const d=await doctor({probe:async n=>{if(n==='kokoro')throw Error('secret');}});assert.equal(d.status,'dependencies-missing');assert.equal(d.checks.length,5);assert.equal(d.checks.find(x=>x.name==='kokoro')?.ok,false);assert.ok(!JSON.stringify(d).includes('secret'));});
test('doctor success contract',async()=>assert.equal((await doctor({probe:async()=>{}})).status,'dependencies-present'));
test('list reads durable jobs without executing them',async()=>{const dir=await mkdtemp(join(tmpdir(),'cli-'));try{assert.deepEqual(await listJobs(join(dir,'missing')),[]);const j=await createJob({scenarioId:'vid-auth-001',environment:'isolated-test',mode:'execute',publicationApproved:false},{root:dir});assert.deepEqual(await listJobs(dir),[summarize(j.state)]);}finally{await rm(dir,{recursive:true,force:true});}});

test('accept client scenario and standard auth without SSO selector',()=>{const p=profile();p.scenarioId='client-demo-001';p.authProfile.mode='standard';delete p.authProfile.markers.ssoButton;assert.equal(validateCliProfile(p).scenarioId,'client-demo-001');assert.throws(()=>validateCliProfile({...p,scenarioId:'../escape'}));});

test('plan optionally accepts a profile path without running browser',()=>{assert.equal(parseArgs(['plan','profile.json']).profile,'profile.json');assert.throws(()=>parseArgs(['plan','profile.json','--yes']));});
test('profile rejects unknown nested fields and ambiguous routes',()=>{const p=profile();assert.throws(()=>validateCliProfile({...p,authProfile:{...p.authProfile,password:'fake'}}));assert.throws(()=>validateCliProfile({...p,authProfile:{...p.authProfile,urls:{...p.authProfile.urls,register:p.authProfile.urls.login}}}));assert.throws(()=>validateCliProfile({...p,authProfile:{...p.authProfile,markers:{...p.authProfile.markers,registrationSuccess:p.authProfile.markers.loginForm}}}));});
