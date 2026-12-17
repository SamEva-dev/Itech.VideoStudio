import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildVoiceInventory,runReviewedNarration} from '../src/core/narration-package.mjs';
const id='12345678-1234-1234-1234-123456789abc';
const profile={fr:{voice:'ff_siwis',speed:1},en:{voice:'af_heart',speed:1}};
async function packageFixture(root){await mkdir(root,{recursive:true});for(const l of ['fr','en']){await mkdir(join(root,l));await writeFile(join(root,l,id+'.wav'),'fixture');await writeFile(join(root,l+'.srt'),'subtitle');}await writeFile(join(root,'manifest.json'),JSON.stringify({id,publicationApproved:false,scenes:[{id,audio:{fr:`fr/${id}.wav`,en:`en/${id}.wav`}}]}));await writeFile(join(root,'timing.json'),JSON.stringify({publicationApproved:false,status:'capture-voice-ready-for-review',source:{workspaceId:id,projectId:id,scenarioId:id,revision:1}}));}
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'voice-package-'));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
test('inventory contains both languages, subtitles and metadata with hashes',()=>fixture(async root=>{await packageFixture(root);const result=await buildVoiceInventory(root);assert.equal(result.files.length,6);assert.ok(result.files.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)));assert.equal(result.publicationApproved,false);}));
test('missing voice rejects inventory',()=>fixture(async root=>{await packageFixture(root);await rm(join(root,'fr',id+'.wav'));await assert.rejects(buildVoiceInventory(root));}));
test('combined pipeline uses same draft and approval and publishes local inventory',()=>fixture(async root=>{const draft={sample:true};const approve=()=>true;const result=await runReviewedNarration({profile,approve,outputRoot:root,generate:async o=>{assert.equal(o.approve,approve);return draft;},voice:async o=>{assert.equal(o.draft,draft);assert.equal(o.approve,approve);const dir=join(o.outputRoot,'voice');await packageFixture(dir);return {dir};}});assert.equal(result.files,6);assert.equal(JSON.parse(await readFile(join(result.dir,'inventory.json'),'utf8')).status,'local-inventory');assert.equal((await readdir(root)).length,1);}));
test('failed generation leaves no package',()=>fixture(async root=>{await assert.rejects(runReviewedNarration({profile,approve:()=>false,outputRoot:root,generate:async()=>{throw Error('denied');},voice:()=>assert.fail()}));assert.deepEqual(await readdir(root),[]);}));
