import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAgentLogger} from '../src/agent/agent-local-log.mjs';
import {readManagedConsent} from '../src/agent/managed-configuration.mjs';

test('consent accepts explicit oui, retries invalid response, denies explicit non and interruption',async()=>{
 const logs:string[]=[];const log=(s:string)=>logs.push(s);const signal=new AbortController().signal;
 const responses=['unknown-attacker-input',' OUI\r '];
 assert.equal(await readManagedConsent(async()=>responses.shift(),signal,log),true);
 assert.equal(await readManagedConsent(async()=>'non',signal,log),false);
 assert.equal(await readManagedConsent(async()=>{throw Error('SECRET');},signal,log),false);
 assert.ok(logs.some(x=>x.includes('accordé')));assert.ok(logs.some(x=>x.includes('refusé')));
 assert.ok(logs.every(x=>!x.includes('SECRET')&&!x.includes('unknown-attacker-input')));
 const c=new AbortController();c.abort();
 assert.equal(await readManagedConsent(async()=>{assert.fail('aborted prompt');},c.signal,log),false);
});
test('local daily journal records timestamps and PID, sanitizes newlines and remains bounded',()=>{
 const root=mkdtempSync(join(tmpdir(),'ivs-agent-log-'));
 try{
  const outputs:string[]=[],warnings:string[]=[];
  const log=createAgentLogger(root,{now:()=>new Date('2026-12-18T18:00:00Z'),pid:12,maxBytes:150,output:s=>outputs.push(s),warn:s=>warnings.push(s)});
  log('Heartbeat accepté\nindicator');log('a'.repeat(150));log('b'.repeat(150));
  const file=readFileSync(join(root,'Itech.VideoStudio','Agent','logs','agent-2026-12-18.log'),'utf8');
  assert.match(file,/\[2026-12-18T18:00:00.000Z\] \[PID 12\] Heartbeat accepté indicator\n/);
  assert.ok(Buffer.byteLength(file)<150);assert.equal(outputs.length,3);assert.equal(warnings.length,1);
 }finally{rmSync(root,{recursive:true,force:true});}
});
