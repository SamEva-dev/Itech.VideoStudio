import test from 'node:test';
import assert from 'node:assert/strict';
import {validateConsent,preauthorizedConsent,performAction,inspectCandidate} from '../src/agent/functional-capture.mjs';
import {validateAutomation,automaticDecision,acceptsAutomationProof,inspectAutomationElement} from '../src/agent/functional-automation.mjs';
const consent={groupStartup:true,skipEmptyPrerequisites:true,startEmptyScenes:true,captureAcquisition:true};
const origin='http://localhost:4200';
const policy=validateAutomation({routes:['/properties'],verifyVisible:true,readOnlyLinkClicks:true});
const action={kind:'click',target:'Properties',instruction:'Open the property list',phase:'when'};
const chosen={kind:'link',label:'Properties'};
const meta={kind:'link',text:'Properties',href:origin+'/properties'};
test('advanced session requires explicit UI policy; old bundles remain valid',()=>{
 assert.equal(validateConsent(null,false,null),null);
 assert.deepEqual(validateConsent(consent,true,policy),consent);
 for(const args of [[consent,false,policy],[null,true,policy],[{...consent,skipEmptyPrerequisites:'yes'},true,policy],[{...consent,unknown:true},true,policy],[{groupStartup:false,skipEmptyPrerequisites:false,startEmptyScenes:false,captureAcquisition:false},true,policy]] as const)assert.throws(()=>validateConsent(...args),/FUNCTIONAL_CONSENT_POLICY/);
});
test('session consent never skips session itself, nonempty/missing prerequisites or action confirmations',()=>{
 const p=validateConsent(consent,true,policy);
 for(const kind of ['session','action','verify','authenticate','review','focus','submit'])assert.equal(preauthorizedConsent(p,kind,''),false,kind);
 for(const kind of ['automation','form_policy','open','capture'])assert.equal(preauthorizedConsent(p,kind),true,kind);
 for(const kind of ['prerequisites','scene']){
  assert.equal(preauthorizedConsent(p,kind,''),true);assert.equal(preauthorizedConsent(p,kind,'  '),true);
  assert.equal(preauthorizedConsent(p,kind,'Créer un compte fictif'),false);assert.equal(preauthorizedConsent(p,kind),false);
 }
 assert.equal(preauthorizedConsent(null,'capture'),false);
});
test('preauthorized click is direct GET only for observed exact allowed read-only link',()=>{
 assert.deepEqual(automaticDecision(policy,action,chosen,meta,origin),{kind:'navigate',url:meta.href});
 for(const m of [{...meta,href:origin+'/other'},{...meta,href:'https://other.invalid/properties'},{...meta,href:meta.href+'?x=1'},{...meta,kind:'button'},{...meta,text:'Other'}])assert.equal(automaticDecision(policy,action,chosen,m,origin),null);
 assert.equal(automaticDecision(policy,{...action,instruction:'Delete record'},chosen,meta,origin),null);
 assert.equal(automaticDecision(policy,{...action,kind:'authenticate'},chosen,meta,origin),null);
 assert.equal(automaticDecision(validateAutomation({routes:['/properties'],verifyVisible:true}),action,chosen,meta,origin),null);
 assert.throws(()=>validateAutomation({routes:[],verifyVisible:true,readOnlyLinkClicks:true}),/POLICY/);
});
test('advanced click proof only accepted when independently allowed',()=>{
 const plan={actions:[action]},step={actionCount:1,verificationCount:0,automaticCount:1,automaticVerificationCount:0};
 assert.equal(acceptsAutomationProof(policy,plan,step),true);
 assert.equal(acceptsAutomationProof(validateAutomation({routes:['/properties'],verifyVisible:true}),plan,step),false);
});
test('performAction uses GET and never triggers click handler for approved consultation link',async()=>{
 let url=origin+'/',nav=0,clicks=0,approvals=0;
 const handle={evaluate:async(fn:any)=>fn===inspectCandidate?chosen:fn===inspectAutomationElement?meta:null,dispose:async()=>{},click:async()=>{clicks++;}};
 const page={url:()=>url,locator:()=>({elementHandles:async()=>[handle]}),goto:async(dest:string)=>{nav++;url=dest;return {ok:()=>true};},waitForLoadState:async()=>{}};
 const session={page:()=>page,activeId:()=> 'tab',list:()=>[{}]};
 const result=await performAction({session,tab:'tab',origin,action,client:{chat:async()=>({id:'c1'})},model:'test',approve:async()=>{approvals++;return true;},signal:new AbortController().signal,automation:policy});
 assert.equal(result,'automatic-navigation');assert.equal(nav,1);assert.equal(clicks,0);assert.equal(approvals,0);
});
