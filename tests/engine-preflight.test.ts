import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {inspectSources} from '../scripts/preflight.mjs';
const sha256=createHash('sha256').update('export {};').digest('hex');
const path='src/core/narration-package.mjs';
const manifest={version:1,files:[{path,sha256}]};
function fixture(fn:(root:string)=>void){const root=mkdtempSync(join(tmpdir(),'ivs-preflight-'));try{mkdirSync(join(root,'src/core'),{recursive:true});fn(root);}finally{rmSync(root,{recursive:true,force:true});}}
test('preflight reports missing internal source before tests',()=>fixture(root=>assert.deepEqual(inspectSources(root,manifest).errors,[path+': absent ou inaccessible'])));
test('preflight validates restored source and detects modification',()=>fixture(root=>{writeFileSync(join(root,path),'export {};');assert.deepEqual(inspectSources(root,manifest),{errors:[],changed:[]});writeFileSync(join(root,path),'changed');assert.deepEqual(inspectSources(root,manifest),{errors:[],changed:[path]});assert.equal(inspectSources(root,manifest,{strict:true}).errors.length,1);}));
test('preflight rejects path traversal and duplicate entries',()=>fixture(root=>{for(const files of [[{path:'src/../secret',sha256}],[manifest.files[0],manifest.files[0]]])assert.throws(()=>inspectSources(root,{version:1,files}));}));
test('legacy voices entry uses canonical audio implementation',async()=>{const legacy=await import('../src/video/voices.mjs');const current=await import('../src/audio/voices.mjs');assert.equal(legacy.generateProfile,current.generateProfile);assert.equal(legacy.batchBackend,current.batchBackend);});
test('strict preflight detects source omitted from the manifest',()=>fixture(root=>{
 writeFileSync(join(root,path),'export {};');
 writeFileSync(join(root,'src/core/new.mjs'),'export {};');
 assert.deepEqual(inspectSources(root,manifest,{strict:true}).errors,['src/core/new.mjs: absent du manifeste']);
 assert.deepEqual(inspectSources(root,manifest).errors,[]);
}));
