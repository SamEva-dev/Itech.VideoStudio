import test from 'node:test';import assert from 'node:assert/strict';import {validateDraft,fixture,optionIndex,verdict} from '../src/browser/execute-policy.mjs';
import {readFileSync} from 'node:fs';
const b=JSON.parse(readFileSync('sources/briefs/VID-013.json','utf8'));const d={id:b.id,status:'draft',role:b.role,given:b.given,scenes:b.steps.map((s:any,i:number)=>({...s,step:i+1,narration:{fr:'test',en:'test'}}))};
test('draft compatible',()=>assert.equal(validateDraft(d,b),d));
test('draft modifié rejeté',()=>assert.throws(()=>validateDraft({...d,scenes:[{...d.scenes[0],action:'delete'},...d.scenes.slice(1)]},b)));
test('fixture unique et dates futures',()=>{const f=fixture(new Date('2026-12-10T00:00:00Z'),'12345678-1234-1234-1234-123456789abc');assert.equal(f.startDate,'2027-01-09');assert.ok(f.endDate>f.startDate);assert.ok(f.name.length<=80);});
test('choix strict',()=>{assert.equal(optionIndex('2',2),1);for(const x of ['0','3','1.5','a','']) assert.throws(()=>optionIndex(x,2));});
test('aucun succès sans persistance',()=>{assert.equal(verdict(true,true,false),'unconfirmed-write');assert.equal(verdict(false,false,false),'blocked');assert.equal(verdict(true,true,true),'passed-assisted');});
