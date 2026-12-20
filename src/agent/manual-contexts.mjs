import {createOriginPolicy} from '../core/navigation.mjs';
import {validControlRoute} from './manual-recorder-control.mjs';
const roleNames=['identity','mail'];
const fail=()=>{throw Error('MANUAL_CONTEXT_INVALID');};
export function validatedContexts(primaryOrigin,contexts){
 if(!Array.isArray(contexts)||contexts.length>2)return null;
 try{
  const roles=new Set(),origins=new Set([primaryOrigin]);
  return contexts.map(c=>{
   if(!c||!roleNames.includes(c.role)||roles.has(c.role)||typeof c.origin!=='string'||origins.has(c.origin))fail();
   const policy=createOriginPolicy([c.origin],{allowLoopbackHttp:true});
   const url=new URL(policy.assert(c.url));
   if(url.origin!==c.origin||url.search||url.hash||url.username||url.password||!/^\/[A-Za-z0-9._\/-]*$/.test(url.pathname)||url.pathname.includes('//'))fail();
   roles.add(c.role);origins.add(c.origin);
   return {role:c.role,origin:c.origin,url:url.href};
  });
 }catch{return null;}
}
export function classifyContext(raw,primaryOrigin,contexts){
 try{
  const u=new URL(raw);
  if(u.username||u.password)return 'protected';
  if(u.origin===primaryOrigin)return !u.search&&!u.hash&&validControlRoute(u.pathname)?'application':'protected';
  return contexts.find(c=>c.origin===u.origin)?.role??'protected';
 }catch{return 'protected';}
}
// All slots share one isolated browser context so OIDC can return to the application.
// A slot is opened only via a registered URL. Unmanaged popups are not adopted.
export function createManualContexts({session,primary,contexts,attach,record,signal}){
 const slots=new Map(),configs=new Map([['application',primary],...contexts.map(c=>[c.role,c])]);
 let activeTab='application',activeContext='application',reviewRequired=false,reportedContext=null,visiblePrimary=false,started=false;
 const markProtected=()=>{if(!reviewRequired){reviewRequired=true;record('context-protected','protected');}};
 const roleOf=id=>[...slots].find(([,v])=>v===id)?.[0];
 const knownTabs=()=>{const list=session.list();if(list.length>3||list.some(t=>!roleOf(t.id)))fail();return list;};
 const state=()=>started?{activeTab,activeContext,openTabs:[...slots.keys()],reviewRequired}:null;
 async function refresh(){
  signal.throwIfAborted();
  const list=knownTabs(),ids=new Set(list.map(t=>t.id));
  for(const [role,id] of slots)if(!ids.has(id))slots.delete(role);
  if(!slots.has('application'))return false;
  let active=roleOf(session.activeId());
  if(!active){await session.activate(slots.get('application'));active='application';}
  const visible=[];
  // Visibility alone; never inspect DOM/content on protected tabs.
  for(const [role,id] of slots){
   const seen=await session.page(id).evaluate(()=>document.visibilityState==='visible').catch(()=>false);
   if(seen===true)visible.push(role);
  }
  if(visible.length===1&&visible[0]!==active){session.adoptActive(slots.get(visible[0]));active=visible[0];}
  activeTab=active;activeContext=classifyContext(session.page(slots.get(active)).url(),primary.origin,contexts);
  visiblePrimary=visible.length===1&&visible[0]==='application';
  if(activeTab!=='application'||activeContext!=='application')markProtected();
  const observedRole=activeContext==='protected'?activeTab:activeContext;
  if(observedRole!==reportedContext){record('context',observedRole);reportedContext=observedRole;}
  started=true;return true;
 }
 function safePrimary(){
  try{return started&&activeTab==='application'&&activeContext==='application'&&!reviewRequired&&visiblePrimary&&session.activeId()===slots.get('application')&&classifyContext(session.page(slots.get('application')).url(),primary.origin,contexts)==='application'&&knownTabs().length===slots.size;}
  catch{return false;}
 }
 async function open(role){
  signal.throwIfAborted();if(!configs.has(role))fail();
  if(slots.has(role)){await session.activate(slots.get(role));return refresh();}
  knownTabs();
  const id=await session.open();slots.set(role,id);
  const page=session.page(id);
  try {
  await attach(page,role);
  page.on('framenavigated',frame=>{
   if(frame!==page.mainFrame())return;
   if(role!=='application'||classifyContext(page.url(),primary.origin,contexts)!=='application')markProtected();
  });
  if(role!=='application')markProtected();
  await session.navigate(id,configs.get(role).url,8000);
  return await refresh();
  }catch(error){try{await session.closeTab(id);}catch{}slots.delete(role);throw error;}
 }
 async function command(kind){
  try{
   if(kind==='review-context'){
    if(!await refresh()||activeTab!=='application'||activeContext!=='application'||!visiblePrimary||!reviewRequired)return 'rejected';
    reviewRequired=false;return 'applied';
   }
   if(!kind.startsWith('tab-')||!configs.has(kind.slice(4)))return 'rejected';
   if(!await open(kind.slice(4))||activeTab!==kind.slice(4))return 'rejected';
   return 'applied';
  }catch{markProtected();return 'rejected';}
 }
 return {open,refresh,state,safePrimary,primaryTab:()=>slots.get('application'),markProtected,command};
}
