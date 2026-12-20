import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateProfile,generateProfile} from '../src/audio/voices.mjs';
const profile={fr:{voice:'ff_siwis',speed:1},en:{voice:'af_heart',speed:1}};
test('profil bilingue',()=>assert.equal(validateProfile(profile),profile));
test('voix incompatible',()=>assert.throws(()=>validateProfile({...profile,fr:profile.en})));
test('vitesse invalide',()=>assert.throws(()=>validateProfile({...profile,en:{voice:'af_heart',speed:2}})));
test('profil incomplet',()=>assert.throws(()=>validateProfile({fr:profile.fr})));
test('lot audio et rapport',async()=>{const root=await mkdtemp(join(tmpdir(),'voices-'));try{let calls=0;const dir=await generateProfile({profile,root,backend:async jobs=>{calls++;assert.equal(jobs.length,2);for(const j of jobs)await writeFile(j.output,'mock');},probe:()=>({sampleRate:24000,channels:1,codec:'pcm_s16le',durationSeconds:2})});assert.equal(calls,1);const r=JSON.parse(await readFile(join(dir,'report.json'),'utf8'));assert.equal(r.samples.length,2);assert.equal(r.publicationApproved,false);}finally{await rm(root,{recursive:true,force:true});}});
test('fichiers du moteur audio présents',async()=>{for(const path of ['../src/audio/voices_worker.py','../src/audio/kokoro_worker.py','../src/audio/diagnose.mjs','../config/voices/pedagora.json']) assert.ok((await readFile(new URL(path,import.meta.url))).length>0,path);});

test('voice pause configuration is optional and bounded per language',()=>{
 const p={fr:{...profile.fr,pauseMs:450},en:{...profile.en,pauseMs:0}};
 assert.equal(validateProfile(p),p);
 for(const pauseMs of [-1,1001,1.5,'300',null])assert.throws(()=>validateProfile({...p,fr:{...p.fr,pauseMs}}));
});

test('local pronunciation aliases reject non-dictionary or unsafe content',()=>{
 assert.doesNotThrow(()=>validateProfile({...profile,fr:{...profile.fr,pronunciations:{API:'a pé i',SSO:'ès ès o'}}}));
 for(const pronunciations of [[],{'a b':'hello'},{API:'<script>'},{API:'a\nb'},Object.fromEntries(Array.from({length:33},(_,i)=>['a'+i,'a']))])assert.throws(()=>validateProfile({...profile,fr:{...profile.fr,pronunciations}}));
});
