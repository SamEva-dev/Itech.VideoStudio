import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {preflight,prepare} from '../src/core/pilot-preflight.mjs';
const template=JSON.parse(await readFile(new URL('../config/pilots/pedagora.template.json',import.meta.url),'utf8'));
const ready=()=>{const p=structuredClone(template);p.authProfile.urls.register=p.authProfile.origins[0]+'/register-fixture';p.authProfile.markers.registrationSuccess='#fixture-created';return p;};
test('shipped template intentionally blocked',()=>{const r=preflight(template);assert.equal(r.status,'profile-blocked');assert.ok(r.blockers.includes('REGISTER_ROUTE_UNVERIFIED'));});
test('static complete profile does not authorize execution',()=>{const r=preflight(ready());assert.equal(r.status,'profile-static-check-passed');assert.equal(r.executionApproved,false);assert.equal(r.liveChecksPerformed,false);});
test('reject unexpected origins and routes',()=>{const p=ready();p.authProfile.origins.push('https://other.example.test');p.authProfile.urls.register='https://other.example.test/register';assert.ok(preflight(p).blockers.includes('REGISTER_ROUTE_INVALID'));assert.ok(preflight(p).blockers.includes('STAGING_ORIGINS_INVALID'));});
test('reject query and wrong email mode',()=>{const p=ready();p.authProfile.urls.register+='?secret=x';p.authProfile.emailVerification='required';const r=preflight(p);assert.ok(r.blockers.includes('REGISTER_ROUTE_INVALID'));assert.ok(r.blockers.includes('EMAIL_MODE_INVALID'));assert.ok(!JSON.stringify(r).includes('secret'));});
test('reject ambiguous registration proof and added secret fields',()=>{const p=ready();p.authProfile.markers.registrationSuccess=p.authProfile.markers.loginForm;p.authProfile.password='dummy';const r=preflight(p);assert.ok(r.blockers.includes('REGISTRATION_PROOF_AMBIGUOUS'));assert.ok(r.blockers.includes('PROFILE_SHAPE_INVALID'));});
test('prepare requires review, refuses incomplete profile and never overwrites',async t=>{const dir=await mkdtemp(join(tmpdir(),'preflight-'));t.after(()=>rm(dir,{recursive:true,force:true}));const out=join(dir,'profile.json');await assert.rejects(prepare(template,out,'--reviewed-pilot-profile'));await assert.rejects(prepare(ready(),out,''));await prepare(ready(),out,'--reviewed-pilot-profile');assert.deepEqual(JSON.parse(await readFile(out,'utf8')),ready());await assert.rejects(prepare(ready(),out,'--reviewed-pilot-profile'));});

test('specific preflight remains restricted to Pedagora pilot and SSO',()=>{const p=ready();p.scenarioId='client-demo-001';p.authProfile.mode='standard';assert.ok(preflight(p).blockers.includes('PILOT_ID_OR_MODE_INVALID'));});
