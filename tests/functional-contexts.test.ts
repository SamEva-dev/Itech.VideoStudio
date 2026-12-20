import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {contextRole,validateProductionContexts,createProductionContexts,protectedSegment} from '../src/agent/functional-contexts.mjs';
import {encodeSegment} from '../src/core/segment-capture.mjs';
import {validApprovalRequest} from '../src/agent/capture-approval.mjs';
const origin='https://demo.test',identity={role:'identity',origin:'https://id.test',url:'https://id.test/login'},mail={role:'mail',origin:'https://mail.test',url:'https://mail.test/inbox'};
const action=(kind,target)=>({kind,target,phase:'when',instruction:'Local'});
const actions=[action('switch_context','AuthGate'),action('authenticate','SSO'),action('switch_context','Mailbox'),action('request_input','Message de test'),action('switch_context','Application'),{...action('verify','Bienvenue'),phase:'then'}];
const bundle=(steps=actions,contexts=[identity,mail])=>({scenario:{appOrigin:origin},application:{identityOrigin:identity.origin,mailOrigin:mail.origin},contexts,remoteReview:true,uiApprovals:true,scenes:[{plan:{actions:steps}}]});
test('multi-context plan requires reviewed mode, exact known aliases and return per scene',()=>{
 assert.deepEqual(validateProductionContexts(bundle()),[identity,mail]);assert.equal(contextRole('Application principale'),'application');
 for(const b of [bundle(actions.slice(0,4)),bundle([action('switch_context','AuthGate'),action('click','Login'),action('switch_context','Application')]),bundle([action('switch_context','unknown')]),bundle(actions,[identity]),{...bundle(),remoteReview:false},{...bundle(),contexts:[]}])assert.throws(()=>validateProductionContexts(b),/FUNCTIONAL_APP_CONTEXT/);
});
function fixture(){
 let active='main',count=0;const pages=new Map(),calls:string[]=[];
 const page=(url)=>({url:()=>url,set:u=>url=u,evaluate:async()=>true});
 pages.set('main',page(origin+'/connexion'));
 const session={activeId:()=>active,list:()=>[...pages.keys()].map(id=>({id})),page:id=>pages.get(id),activate:async id=>{active=id;calls.push('activate:'+id);},open:async url=>{const id='aux'+(++count);pages.set(id,page(url));active=id;calls.push('open:'+url);return id;},closeTab:async id=>{pages.delete(id);calls.push('close:'+id);}};
 const ctrl=createProductionContexts({session,tab:'main',origin,contexts:[identity,mail],signal:new AbortController().signal});
 return {ctrl,session,calls,pages};
}
test('approval opens only requested registered context; local instructions never become browser operations',async()=>{
 const {ctrl,calls,session}=fixture();const requests:string[]=[];const approve=async kind=>{requests.push(kind);return true;};
 await ctrl.assertReady();
 await assert.rejects(ctrl.protectedAction(actions[0],async()=>false),/FUNCTIONAL_DECLINED/);assert.equal(calls.length,0);
 await ctrl.protectedAction(actions[0],approve);await assert.rejects(ctrl.assertReady(),/FUNCTIONAL_APP_CONTEXT/);
 await ctrl.protectedAction(actions[1],approve);await ctrl.protectedAction(actions[2],approve);await ctrl.protectedAction(actions[3],approve);
 assert.equal(session.list().length,3);await ctrl.protectedAction(actions[4],approve);await ctrl.assertReady();
 assert.deepEqual(requests,['context-open','manual','context-open','manual','context-return']);assert.equal(session.list().length,1);
 assert.ok(calls.includes('open:'+identity.url));assert.ok(calls.includes('open:'+mail.url));
});
test('same-tab authentication requires clean route and explicit return confirmation; popup rejected',async()=>{
 const {ctrl,session,pages}=fixture();const p=pages.get('main');
 await assert.rejects(ctrl.protectedAction(action('authenticate','SSO'),async kind=>{if(kind==='manual')p.set(origin+'/connexion?code=secret');return true;}),/FUNCTIONAL_APP_CONTEXT/);
 p.set(origin+'/connexion');
 await assert.rejects(ctrl.protectedAction(action('authenticate','SSO'),async kind=>kind==='manual'),/FUNCTIONAL_DECLINED/);
 await ctrl.protectedAction(action('authenticate','SSO'),async()=>true);await ctrl.assertReady();
 await session.open(identity.url);await assert.rejects(ctrl.assertReady(),/FUNCTIONAL_APP_CONTEXT/);
});
test('protected card requires approval and review, contains no browser pixels and encodes exact duration',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ivs-protected-')),signal=new AbortController().signal;
 try{
  await assert.rejects(protectedSegment({root,signal,approve:()=>false,review:()=>{throw Error('must not review');}}),/FUNCTIONAL_DECLINED/);
  const fixed=await readFile(new URL('../src/agent/protected-context.png',import.meta.url));
  await assert.rejects(protectedSegment({root,signal,approve:()=>true,review:()=>false}),/FUNCTIONAL_DECLINED/);
  const segment=await protectedSegment({root,signal,approve:()=>true,review:frames=>{assert.equal(frames.length,4);assert.ok(frames.every(f=>f.equals(fixed)));return true;}});
  const encoded=await encodeSegment({segment,approve:()=>true});assert.equal(encoded.frames,60);assert.equal(encoded.durationSeconds,2);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('context approval transport accepts only correlated role actions without data payload',()=>{
 const sceneId='11111111-2222-3333-4444-555555555555';
 for(const kind of ['context-open','context-return']){
  assert.ok(validApprovalRequest({kind,sceneId,actionIndex:1}));
  assert.equal(validApprovalRequest({kind,sceneId,actionIndex:1,observedLabel:'secret'}),false);
  assert.equal(validApprovalRequest({kind,sceneId,actionIndex:1,url:'https://id.test'}),false);
  assert.equal(validApprovalRequest({kind,sceneId,actionIndex:25}),false);
 }
});
test('a different primary route after return review is not silently accepted',async()=>{
 const {ctrl,pages}=fixture();await ctrl.protectedAction(action('authenticate','SSO'),async()=>true);
 pages.get('main').set(origin+'/other');await assert.rejects(ctrl.assertReady(),/FUNCTIONAL_APP_CONTEXT/);
});
