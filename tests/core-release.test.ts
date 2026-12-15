import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkRelease} from '../scripts/check-release.mjs';
function fixture(fn:(d:string)=>void){const d=mkdtempSync(join(tmpdir(),'release-'));try{mkdirSync(join(d,'docs/release'),{recursive:true});writeFileSync(join(d,'package.json'),JSON.stringify({name:'demo',version:'0.2.0',private:true}));writeFileSync(join(d,'docs/release/baseline.json'),JSON.stringify({channel:'development',stable:false,publicationApproved:false}));fn(d);}finally{rmSync(d,{recursive:true,force:true});}}
test('missing locks remain explicit development limitations',()=>fixture(d=>{const r=checkRelease(d);assert.equal(r.status,'development-check-passed');assert.equal(r.stableEligible,false);assert.equal(r.pending.length,4);}));
test('direct Python references block release check',()=>fixture(d=>{writeFileSync(join(d,'requirements-tts.windows.lock.txt'),'demo @ file:///local');assert.deepEqual(checkRelease(d).issues,['PYTHON_WINDOWS_LOCK_INVALID']);}));
test('mismatched npm lock blocks release check',()=>fixture(d=>{writeFileSync(join(d,'package-lock.json'),JSON.stringify({name:'demo',version:'0.1.0'}));assert.deepEqual(checkRelease(d).issues,['NODE_LOCK_MISMATCH']);}));
test('publication approval cannot be enabled in development manifest',()=>fixture(d=>{writeFileSync(join(d,'docs/release/baseline.json'),JSON.stringify({channel:'development',stable:false,publicationApproved:true}));assert.deepEqual(checkRelease(d).issues,['BASELINE_POLICY']);}));
