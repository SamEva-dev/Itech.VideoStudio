import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reserveRegistration} from '../src/core/authentication-adapters.mjs';
test('concurrent registrations share a durable origin reservation',async t=>{const root=await mkdtemp(join(tmpdir(),'registration-claim-'));t.after(()=>rm(root,{recursive:true,force:true}));const attempts=await Promise.allSettled([reserveRegistration(root,'https://app.example.test/a','job-a'),reserveRegistration(root,'https://app.example.test/b','job-b')]);assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.filter(x=>x.status==='rejected').length,1);await assert.rejects(reserveRegistration(root,'https://app.example.test','job-c'),/REGISTRATION_RECONCILIATION_REQUIRED/);await reserveRegistration(root,'https://other.example.test','job-d');const dir=join(root,'.registration-claims'),files=await readdir(dir);assert.equal(files.length,2);for(const file of files){assert.match(file,/^[a-f0-9]{64}\.json$/);const content=await readFile(join(dir,file),'utf8');assert.ok(!content.includes('https:'));assert.equal(JSON.parse(content).publicationApproved,false);}});
