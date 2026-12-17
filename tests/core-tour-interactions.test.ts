import test from 'node:test';
import assert from 'node:assert/strict';
import {createOriginPolicy} from '../src/core/navigation.mjs';
import {executeTourInteraction,validateInteraction} from '../src/core/tour-interactions.mjs';
import {scenarioTour} from '../src/core/scenario-tour.mjs';
import {randomUUID} from 'node:crypto';
const policy=createOriginPolicy(['https://demo.test']);
const step={action:'click',target:'testid:menu',timeoutSeconds:5};
function fixture({eligible=true,count=1,after='https://demo.test/',popup=false}={}){let url='https://demo.test/',clicks=0;const locator={waitFor:async()=>{},count:async()=>count,evaluate:async()=>eligible,click:async()=>{clicks++;url=after;},};const page={url:()=>url,getByTestId:(id)=>{assert.equal(id,'menu');return locator;},waitForURL:async(u)=>assert.equal(url,u)};return {session:{page:()=>page,activeId:()=> 'tab',list:()=>popup&&clicks?[{},{}]:[{}]},clicks:()=>clicks};}
test('interaction accepts only bounded test IDs and safe expected URLs',()=>{for(const patch of [{target:'button:has-text("pay")'},{timeoutSeconds:31},{expectedUrl:'https://other.test/'},{expectedUrl:'https://demo.test/?token=x'},{action:'type'}])assert.throws(()=>validateInteraction({...step,...patch},policy));});
test('approved click and visible wait use exact test id',async()=>{const f=fixture();await executeTourInteraction({session:f.session,tab:'tab',step,policy});await executeTourInteraction({session:f.session,tab:'tab',step:{...step,action:'wait-visible'},policy});assert.equal(f.clicks(),1);});
test('ambiguous and unsupported targets fail before click',async()=>{for(const opts of [{eligible:false},{count:2}]){const f=fixture(opts);await assert.rejects(executeTourInteraction({session:f.session,tab:'tab',step,policy}),/TOUR_TARGET_/);assert.equal(f.clicks(),0);}});
test('unexpected navigation or popup fails closed',async()=>{for(const opts of [{after:'https://demo.test/other'},{popup:true}]){const f=fixture(opts);await assert.rejects(executeTourInteraction({session:f.session,tab:'tab',step,policy}),/TOUR_UNEXPECTED_PAGE/);}});
test('explicit expected navigation and cancellation',async()=>{const f=fixture({after:'https://demo.test/help'});await executeTourInteraction({session:f.session,tab:'tab',step:{...step,expectedUrl:'https://demo.test/help'},policy});const c=new AbortController();c.abort();await assert.rejects(executeTourInteraction({session:f.session,tab:'tab',step,policy,signal:c.signal}),/TOUR_CANCELLED/);});
test('persistent scenario maps approved click and wait after navigation',()=>{const base={tab:0,modifies:false,requiresApproval:true,failure:'stop',precondition:'',expected:''};const steps=[{action:'Navigate',target:'https://demo.test/'},{action:'Click',target:'testid:menu',expected:'url:https://demo.test/help'},{action:'Wait for a visible element',target:'testid:menu'}].map((s,position)=>({...base,...s,position,id:randomUUID()}));const {profile}=scenarioTour({version:1,scenario:{id:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),revision:1,appOrigin:'https://demo.test',mode:'assisted'},steps});assert.deepEqual(profile.steps.map(s=>s.action??'navigate'),['navigate','click','wait-visible']);});
test('persisted modifying click and demo fill map to supervised interactions',()=>{const base={tab:0,modifies:true,requiresApproval:true,failure:'stop',precondition:'',expected:''};const steps=[{action:'Navigate',target:'https://demo.test/',modifies:false},{action:'Click',target:'testid:menu'},{action:'Type text',target:'testid:demo-title'}].map((s,position)=>({...base,...s,position,id:randomUUID()}));const {profile}=scenarioTour({version:1,scenario:{id:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),revision:1,appOrigin:'https://demo.test',mode:'assisted'},steps});assert.deepEqual(profile.steps.map(s=>s.action??'navigate'),['navigate','click','fill-demo']);});
test('demo fill uses fixed text only after field eligibility, never clicks submit',async()=>{let value='',filled=0;const locator={waitFor:async()=>{},count:async()=>1,evaluate:async()=>true,fill:async(v:string)=>{value=v;filled++;},inputValue:async()=>value};const session={page:()=>({url:()=> 'https://demo.test/',getByTestId:()=>locator}),activeId:()=> 'tab',list:()=>[{}]};const s={action:'fill-demo',target:'testid:demo-title',timeoutSeconds:5};await executeTourInteraction({session,tab:'tab',step:s,policy});assert.equal(value,'Demo test');locator.evaluate=async()=>false;await assert.rejects(executeTourInteraction({session,tab:'tab',step:s,policy}),/TOUR_TARGET_UNSUPPORTED/);assert.equal(filled,1);});
test('demo fill DOM policy rejects passwords, non-opted-in fields and existing values',async()=>{
 for(const patch of [{type:'password'},{marker:'false'},{name:'email'},{value:'existing'},{readOnly:true},{private:true}]){
  const field={tagName:'INPUT',type:'text',name:'title',id:'title',marker:'true',disabled:false,readOnly:false,value:'',maxLength:40,private:false,...patch};
  const element={...field,getAttribute:(n:string)=>n==='data-ivs-demo'?field.marker:null,closest:()=>field.private?{}:null};
  const locator={waitFor:async()=>{},count:async()=>1,evaluate:async(fn:Function)=>fn(element),fill:async()=>{throw Error('must not fill');}};
  const session={page:()=>({url:()=> 'https://demo.test/',getByTestId:()=>locator}),activeId:()=> 'tab',list:()=>[{}]};
  await assert.rejects(executeTourInteraction({session,tab:'tab',step:{action:'fill-demo',target:'testid:demo-title',timeoutSeconds:5},policy}),/TOUR_TARGET_UNSUPPORTED/);
 }
});

test('submission contract requires explicit local result and modifying scenario action',()=>{
 const s={...step,action:'submit-demo'};
 assert.throws(()=>validateInteraction(s,policy));assert.throws(()=>validateInteraction({...s,expectedUrl:'https://demo.test/result'},policy));
 const origin='http://localhost:4200',local=createOriginPolicy([origin],{allowLoopbackHttp:true});
 assert.doesNotThrow(()=>validateInteraction({...s,expectedUrl:origin+'/result'},local));
 const b={version:1,scenario:{id:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),revision:1,appOrigin:origin,mode:'assisted'},steps:[{action:'Navigate',target:origin+'/form',modifies:false,expected:''},{action:'Submit demo form',target:'testid:save',modifies:true,expected:'url:'+origin+'/result'}].map((x,position)=>({...x,position,id:randomUUID(),tab:0,requiresApproval:true,failure:'stop',precondition:''}))};
 assert.equal(scenarioTour(b).profile.steps[1].action,'submit-demo');b.steps[1].expected='';assert.throws(()=>scenarioTour(b));
});

test('demo submit policy allows only opted-in fixed demo values and refuses sensitive or hidden fields',async()=>{
 const origin='http://localhost:4200',policy=createOriginPolicy([origin],{allowLoopbackHttp:true});
 for(const variant of ['ok','hidden','password','unmarked','external','empty','override','no-validation','wrong-value','sensitive','popup-target']){
  let url=origin+'/form',clicks=0;
  const form:any={getAttribute:(n:string)=>n==='data-ivs-demo-submit'&&variant!=='unmarked'?'true':null,closest:()=>null,noValidate:variant==='no-validation',method:'post',target:variant==='popup-target'?'_blank':'',action:variant==='external'?'https://other.test/':origin+'/result'};
  const button:any={tagName:'BUTTON',type:'submit',form,disabled:false,ownerDocument:{URL:url,baseURI:url},closest:(s:string)=>s==='form'?form:null,getAttribute:(n:string)=>n==='data-ivs-demo-submit'?'true':null,hasAttribute:(n:string)=>variant==='override'&&n==='formaction'};
  const field={tagName:'INPUT',type:variant==='password'?'password':variant==='hidden'?'hidden':'text',name:variant==='sensitive'?'email':'title',id:'title',disabled:false,readOnly:false,value:variant==='empty'?'':variant==='wrong-value'?'not fixed':'Demo test',validity:{valid:true},getAttribute:(n:string)=>n==='data-ivs-demo'?'true':null,closest:()=>null};
  form.elements=[field,button];
  const locator={waitFor:async()=>{},count:async()=>1,evaluate:async(fn:Function)=>fn(button),click:async()=>{clicks++;url=origin+'/result';}};
  const page={url:()=>url,getByTestId:()=>locator,waitForURL:async(u:string)=>assert.equal(url,u)};
  const session={page:()=>page,activeId:()=> 'tab',list:()=>[{}]};
  const op=()=>executeTourInteraction({session,tab:'tab',step:{action:'submit-demo',target:'testid:save',expectedUrl:origin+'/result',timeoutSeconds:5},policy});
  if(variant==='ok'){await op();assert.equal(clicks,1);}else{await assert.rejects(op(),/TOUR_TARGET_UNSUPPORTED/);assert.equal(clicks,0,variant);}
 }
});
