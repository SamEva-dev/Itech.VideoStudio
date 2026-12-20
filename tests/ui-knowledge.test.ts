import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {observation,rememberUi,knownUiLabels} from '../src/agent/ui-knowledge.mjs';
test('observed link hints are scoped, bounded and never include routes in planner hints',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ivs-ui-'));try{
 const env={IVS_UI_KNOWLEDGE_DIR:dir,IVS_UI_KNOWLEDGE_SCOPE:'demo-fr'},id='11111111-1111-1111-1111-111111111111',projectId='22222222-2222-2222-2222-222222222222',signature='a'.repeat(64),origin='https://demo.test';
 const entry=observation('Catalogue',origin+'/home',origin+'/catalogue',origin);assert.ok(entry);
 for(const [label,from,to] of [['Password',origin+'/home',origin+'/catalogue'],['Catalogue',origin+'/user/123',origin+'/catalogue'],['Catalogue',origin+'/home?token=abc',origin+'/catalogue'],['Catalogue',origin+'/home','https://other.test/catalogue']])assert.equal(observation(label,from,to,origin),null);
 await rememberUi(env,{workspaceId:id,projectId,signature,environment:'Staging'},[entry]);
 const files=await readdir(dir);assert.equal(files.length,1);const data=JSON.parse(await readFile(join(dir,files[0]),'utf8'));assert.equal(data.version,1);assert.equal(data.links[0].to,'/catalogue');
 const request={projectId,applicationSignature:signature,source:{environment:'Staging',scene:{when:'Ouvrir Catalogue'}}};
 assert.deepEqual(await knownUiLabels(env,id,request),['Catalogue']);
 assert.deepEqual(await knownUiLabels({...env,IVS_UI_KNOWLEDGE_SCOPE:'other-fr'},id,request),[]);
 assert.deepEqual(await knownUiLabels(env,projectId,request),[]);
 assert.deepEqual(await knownUiLabels(env,id,{...request,applicationSignature:'b'.repeat(64)}),[]);
 assert.deepEqual(await knownUiLabels(env,id,{...request,source:{...request.source,environment:'Local'}}),[]);
 assert.deepEqual(await knownUiLabels(env,id,{...request,source:{...request.source,scene:{when:'Une autre rubrique'}}}),[]);
 }finally{await rm(dir,{recursive:true,force:true});}
});
