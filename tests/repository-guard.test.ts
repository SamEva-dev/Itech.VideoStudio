import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowedPath,secretKinds,checkRepository} from '../scripts/check-repository.mjs';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
test('approved source and fixture paths',()=>{for(const p of ['src/core/jobs.mjs','tests/core-jobs.test.ts','config/pedagora.json','examples/core/assets/demo-logo.png','output/.gitkeep','package-lock.json','LICENSE','engine-dependencies.json','scripts/agent/Start-Agent.cmd','scripts/agent/Unblock-Agent.cmd','src/agent/protected-context.png'])assert.equal(allowedPath(p),true,p);});
test('reject private data, traversal, extra configs and binaries',()=>{for(const p of ['.env','output/report.json','config/customer.json','sources/QA.docx','src/../README.md','src/local/a.ts','examples/core/assets/font.ttf','src/x.pilot.json','src\\x.ts','src/x.png'])assert.equal(allowedPath(p),false,p);});
test('detect credential patterns without returning values',()=>{const token='gh'+'p_'+'a'.repeat(36);assert.deepEqual(secretKinds(token),['github-token']);assert.deepEqual(secretKinds('https://'+'user:pass@example.test'),['credential-url']);assert.deepEqual(secretKinds('public example'),[]);});
test('checks staged blob rather than modified worktree',()=>{const d=mkdtempSync(join(tmpdir(),'git-guard-'));try{const git=(...args:string[])=>execFileSync('git',args,{cwd:d,stdio:'ignore'});git('init');writeFileSync(join(d,'README.md'),'clean');git('add','README.md');assert.equal(checkRepository(d).status,'index-check-passed');writeFileSync(join(d,'README.md'),'gh'+'p_'+'x'.repeat(36));assert.equal(checkRepository(d).status,'index-check-passed');git('add','README.md');assert.equal(checkRepository(d).status,'blocked');writeFileSync(join(d,'README.md'),'clean');git('add','README.md');mkdirSync(join(d,'private'));writeFileSync(join(d,'private','data.json'),'{}');git('add','private/data.json');assert.equal(checkRepository(d).status,'blocked');}finally{rmSync(d,{recursive:true,force:true});}});

test('protected placeholder is accepted only with its known hash',()=>{
 const d=mkdtempSync(join(tmpdir(),'git-guard-asset-'));
 try{
  const git=(...args:string[])=>execFileSync('git',args,{cwd:d,stdio:'ignore'});
  git('init');mkdirSync(join(d,'src/agent'),{recursive:true});
  const p='src/agent/protected-context.png';
  writeFileSync(join(d,p),readFileSync(new URL('../'+p,import.meta.url)));
  git('add',p);assert.equal(checkRepository(d).status,'index-check-passed');
  writeFileSync(join(d,p),'not the known placeholder');git('add',p);
  assert.deepEqual(checkRepository(d).findings,[{path:p,code:'DEMO_ASSET_CHANGED'}]);
 }finally{rmSync(d,{recursive:true,force:true});}
});
