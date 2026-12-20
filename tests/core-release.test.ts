import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkRelease,validatePythonLock} from '../scripts/check-release.mjs';
function fixture(fn:(d:string)=>void){const d=mkdtempSync(join(tmpdir(),'release-'));try{mkdirSync(join(d,'docs/release'),{recursive:true});writeFileSync(join(d,'package.json'),JSON.stringify({name:'demo',version:'0.2.0',private:true}));writeFileSync(join(d,'docs/release/baseline.json'),JSON.stringify({channel:'development',stable:false,publicationApproved:false}));writeFileSync(join(d,'requirements-tts.txt'),'');fn(d);}finally{rmSync(d,{recursive:true,force:true});}}
test('missing locks remain explicit development limitations',()=>fixture(d=>{const r=checkRelease(d);assert.equal(r.status,'development-check-passed');assert.equal(r.stableEligible,false);assert.equal(r.pending.length,4);}));
test('direct Python references block release check',()=>fixture(d=>{writeFileSync(join(d,'requirements-tts.windows.lock.txt'),'demo @ file:///local');assert.deepEqual(checkRelease(d).issues,['PYTHON_WINDOWS_LOCK_INVALID']);}));
test('mismatched npm lock blocks release check',()=>fixture(d=>{writeFileSync(join(d,'package-lock.json'),JSON.stringify({name:'demo',version:'0.1.0'}));assert.deepEqual(checkRelease(d).issues,['NODE_LOCK_MISMATCH']);}));
test('publication approval cannot be enabled in development manifest',()=>fixture(d=>{writeFileSync(join(d,'docs/release/baseline.json'),JSON.stringify({channel:'development',stable:false,publicationApproved:true}));assert.deepEqual(checkRelease(d).issues,['BASELINE_POLICY']);}));

test('Python lock must cover each declared requirement and exact pin',()=>{
 const req='kokoro==0.9.4\nsoundfile\nmisaki[en]';
 assert.deepEqual(validatePythonLock('Kokoro==0.9.4\nSoundFile==1.0\nmisaki==1.0',req),[]);
 assert.deepEqual(validatePythonLock('kokoro==0.9.3\nmisaki==1.0',req),['REQUIRED_PIN_MISMATCH','REQUIRED_PACKAGE_MISSING']);
});
test('Python lock rejects normalized duplicate names and direct references without echoing values',()=>{
 assert.deepEqual(validatePythonLock('some_pkg==1.0\nSome.Pkg==1.0\nexternal @ file:///local','some-pkg'),['DUPLICATE','INVALID']);
});
test('npm dependency drift blocks release even with matching versions',()=>fixture(d=>{
 writeFileSync(join(d,'package.json'),JSON.stringify({name:'demo',version:'0.2.0',private:true,dependencies:{playwright:'1.0.0'}}));
 writeFileSync(join(d,'package-lock.json'),JSON.stringify({name:'demo',version:'0.2.0',packages:{'':{name:'demo',version:'0.2.0',dependencies:{playwright:'2.0.0'}}}}));
 assert.deepEqual(checkRelease(d).issues,['NODE_LOCK_MISMATCH']);
}));
test('release exposes platform-specific lock failures',()=>fixture(d=>{
 writeFileSync(join(d,'requirements-tts.txt'),'kokoro==0.9.4');
 writeFileSync(join(d,'requirements-tts.windows.lock.txt'),'kokoro==0.9.3');
 assert.deepEqual(checkRelease(d).issues,['PYTHON_WINDOWS_LOCK_REQUIRED_PIN_MISMATCH']);
 assert.ok(checkRelease(d).pending.includes('PYTHON_LINUX_LOCK_MISSING'));
}));
