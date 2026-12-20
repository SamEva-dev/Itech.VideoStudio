import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizedHit,executeRemoteCommand,validControlRoutes,validDispatchedCommand} from '../src/agent/manual-recorder-control.mjs';
const origin='https://demo.example.test',url=origin+'/connexion';
const id='12345678-1234-1234-1234-123456789012',frameId='87654321-4321-4321-4321-210987654321';
const viewport={width:1920,height:1080,x:0,y:0,path:'/connexion'};
const target={route:'/dashboard',label:'Tableau de bord',rect:[10,20,110,120]};
const snapshot={id:frameId,hash:'hash',url,projection:{viewport,targets:[target]}};
const command={id,frameId,kind:'click',status:'dispatched',x:30,y:40,expiresAtUtc:new Date(Date.now()+60000).toISOString()};
test('allowlist and command validation reject unsafe routes and coordinates',()=>{
 assert.ok(validControlRoutes(['/connexion','/dashboard']));
 for(const routes of [['/a?x'],['/a/123'],['//foreign'],['/a/../b'],['/a','/a'],['https://foreign.test']])assert.equal(validControlRoutes(routes),false);
 assert.ok(validDispatchedCommand(command));
 for(const c of [{...command,x:1920},{...command,y:-1},{...command,status:'queued'},{...command,kind:'type'},{...command,kind:'pause'}])assert.equal(validDispatchedCommand(c),false);
});
test('hit must match the observed exact target, viewport and point',()=>{
 assert.deepEqual(authorizedHit(snapshot,{viewport,target},30,40,['/dashboard']),{route:'/dashboard',label:'Tableau de bord'});
 for(const hit of [{viewport:{...viewport,y:12},target},{viewport,target:{...target,route:'/other'}},{viewport,target:{...target,rect:[0,0,120,120]}},{viewport,target:null}])assert.equal(authorizedHit(snapshot,hit,30,40,['/dashboard']),null);
 assert.equal(authorizedHit(snapshot,{viewport,target},120,40,['/dashboard']),null);
 assert.equal(authorizedHit(snapshot,{viewport,target},30,40,[]),null);
});
function fixture(){
 let current=url;const navigations:string[]=[],recorded:any[]=[],protects:string[]=[];
 const page={url:()=>current,evaluate:async(_fn:any,arg:any)=>arg.point?{viewport,target}:true,goto:async(u:string)=>{navigations.push(u);current=u;}};
 const args={command,snapshot,session:{page:()=>page,list:()=>[1]},tab:'tab',origin,routes:['/dashboard'],signal:new AbortController().signal,isPrivate:()=>false,record:(...a:any[])=>recorded.push(a),protect:()=>protects.push('yes'),snapshotProvider:async()=>snapshot};
 return {args,navigations,recorded,protects,page};
}
test('remote navigation requires fresh matching screenshot and performs only exact GET',async()=>{
 const f=fixture();assert.equal(await executeRemoteCommand(f.args),'applied');assert.deepEqual(f.navigations,[origin+'/dashboard']);assert.deepEqual(f.recorded,[['click','Tableau de bord']]);
 for(const override of [{snapshotProvider:async()=>({...snapshot,hash:'changed'})},{routes:[]},{isPrivate:()=>true},{command:{...command,expiresAtUtc:new Date(0).toISOString()}},{command:{...command,frameId:id}}]){
  const g=fixture();assert.equal(await executeRemoteCommand({...g.args,...override}),'rejected');assert.deepEqual(g.navigations,[]);
 }
});
test('scroll records actual movement and never navigates',async()=>{
 const f=fixture();const scroll={...command,kind:'scroll-down',x:null,y:null};
 assert.equal(await executeRemoteCommand({...f.args,command:scroll}),'applied');assert.deepEqual(f.recorded,[['scroll','down']]);assert.deepEqual(f.navigations,[]);
 const g=fixture();g.page.evaluate=async()=>false;assert.equal(await executeRemoteCommand({...g.args,command:scroll}),'rejected');assert.deepEqual(g.recorded,[]);
});

import {validControlRules} from '../src/agent/manual-recorder-control.mjs';
test('advanced rules are exact, bounded, and do not accept credentials or selectors as values',()=>{
 const button={kind:'button',route:'/connexion',label:'Menu',value:null},field={kind:'field',route:'/connexion',label:'Recherche',value:'Exemple'};
 assert.ok(validControlRules([button,field]));
 for(const rule of [{...field,value:'person@real.test'},{...field,route:'/x?param=1'},{...button,label:'#menu'},{...button,value:'x'},{...field,value:'<script>'}])assert.equal(validControlRules([rule]),false);
 assert.equal(validControlRules([button,button]),false);
});
test('exact opt-in menu toggle and demo field use a fresh matched element; field protects previews',async()=>{
 for(const kind of ['button','field']){
  const f=fixture(),t={...target,kind,route:'/connexion',label:kind==='button'?'Menu':'Recherche'},s={...snapshot,projection:{viewport,targets:[t]}};
  const rule={kind,route:t.route,label:t.label,value:kind==='field'?'Exemple':null};let clicks=0,fills=0,evaluations=0,protection=0,disposes=0;
  const el={evaluate:async(_fn:any,arg:any)=>{if(arg.x!==undefined)return true;evaluations++;return {kind:'field',label:t.label,type:'search',empty:evaluations===1,matching:evaluations>1,valid:true};},click:async()=>{clicks++;},fill:async(value:string)=>{assert.equal(value,'Exemple');assert.equal(protection,1);fills++;}};
  const page={...f.page,evaluate:async()=>({viewport,target:t}),evaluateHandle:async()=>({asElement:()=>el,dispose:async()=>{disposes++;}})};
  const args={...f.args,session:{page:()=>page,list:()=>[1]},snapshot:s,snapshotProvider:async()=>s,rules:[rule],protect:()=>{protection++;}};
  assert.equal(await executeRemoteCommand(args),'applied');assert.equal(clicks,kind==='button'?1:0);assert.equal(fills,kind==='field'?1:0);assert.equal(protection,kind==='field'?1:0);assert.equal(disposes,1);
  assert.equal(await executeRemoteCommand({...args,rules:[]}),'rejected');
  assert.equal(await executeRemoteCommand({...args,snapshot:{...s,projection:{viewport,targets:[t,t]}},snapshotProvider:async()=>({...s,projection:{viewport,targets:[t,t]}})}),'rejected');
 }
});

import {readNavigationTargets} from '../src/agent/manual-recorder-control.mjs';
test('browser-local projection excludes submissions, ordinary buttons, unrelated routes, auth fields and hidden controls',()=>{
 const g=globalThis as any,keys=['location','innerWidth','innerHeight','scrollX','scrollY','document','getComputedStyle','HTMLAnchorElement'];
 const old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(g,k)]));
 const set=(k:string,v:any)=>Object.defineProperty(g,k,{value:v,configurable:true,writable:true});
 const control=(tagName:string,type:string,label:string,attrs:Record<string,string>={},extra:any={})=>({
  tagName,type,innerText:label,labels:[{innerText:label}],id:'',disabled:false,readOnly:false,form:null,closest:()=>null,matches:()=>false,getAttribute:(k:string)=>attrs[k]??null,hasAttribute:(k:string)=>k in attrs,
  getBoundingClientRect:()=>({left:10,top:20,right:110,bottom:120,width:100,height:100}),...extra
 });
 const valid=control('BUTTON','button','Menu',{'aria-expanded':'false'});
 const ordinary=control('BUTTON','button','Autre');
 const submit=control('BUTTON','submit','Valider',{'aria-expanded':'false'});
 const login=control('INPUT','text','Identifiant',{'autocomplete':'username'});
 const search=control('INPUT','search','Recherche');
 const hidden=control('BUTTON','button','Masqué',{'aria-expanded':'false'},{hidden:true});
 const rules=[valid,ordinary,submit,login,search,hidden].map((x:any)=>({route:'/connexion',kind:x.tagName==='BUTTON'?'button':'field',label:x.innerText}));
 try{
  set('location',{origin,path:'/connexion',pathname:'/connexion'});set('innerWidth',1920);set('innerHeight',1080);set('scrollX',0);set('scrollY',0);
  set('HTMLAnchorElement',class {});set('document',{querySelectorAll:(s:string)=>s==='a[href]'?[]:[valid,ordinary,submit,login,search,hidden]});
  set('getComputedStyle',(x:any)=>({visibility:x.hidden?'hidden':'visible',display:'block',pointerEvents:'auto',opacity:'1'}));
  assert.deepEqual(readNavigationTargets({routes:[],rules}).targets?.map((t:any)=>t.label),['Menu','Recherche']);
  assert.deepEqual(readNavigationTargets({routes:[],rules:rules.map(r=>({...r,route:'/other'}))}).targets,[]);
 }finally{for(const k of keys){const d=old.get(k);if(d)Object.defineProperty(g,k,d);else delete g[k];}}
});
