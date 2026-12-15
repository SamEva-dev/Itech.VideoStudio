import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {registrationDraft,draftStep} from './production.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const slug=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,79}$/.test(s);
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const guard=(ok,msg)=>{if(!ok)throw Error(msg);};
const priorities=['P0','P1','P2','P3'];
export function buildCatalog(raw,policy){
 const input=JSON.parse(raw.toString('utf8'));
 guard(input.version===1&&input.status==='production-drafts-complete'&&slug(input.app)&&input.executionApproved===false&&input.publicationApproved===false,'Invalid draft envelope');
 guard([input.sourceSha256,input.extractionSha256,input.classificationSha256].every(sha),'Invalid provenance');
 guard(policy.version===1&&policy.app===input.app&&policy.sourceSha256===input.sourceSha256,'Policy source mismatch');
 guard(Array.isArray(input.drafts)&&input.drafts.length>0&&input.drafts.length<=10000,'Invalid drafts');
 guard(isDeepStrictEqual(input.pilot,registrationDraft())&&input.pilot.app===input.app,'Invalid pilot');
 const groups=new Map(), ids=new Set(),refs=new Set();
 for(const d of input.drafts){
  guard(d.version===1&&d.app===input.app&&slug(d.id)&&slug(d.feature)&&slug(d.module)&&!ids.has(d.id)&&d.status==='draft'&&d.environment==='isolated-test'&&d.executionApproved===false&&d.publicationApproved===false,'Invalid or duplicate draft');
  guard(priorities.includes(d.qaPriority)&&isDeepStrictEqual(d.languages,['fr','en']),'Invalid priority or languages');
  guard(Array.isArray(d.sourceRefs)&&d.sourceRefs.length===1,'Invalid source references');
  const r=d.sourceRefs[0];
  guard(typeof r.id==='string'&&/^[A-Z][A-Z0-9-]{1,79}$/.test(r.id)&&d.id===`draft-${r.id.toLowerCase()}`&&Number.isSafeInteger(r.startIndex)&&r.startIndex>=0&&Number.isSafeInteger(r.endIndex)&&r.endIndex>=r.startIndex&&r.key===`${r.id}@${r.startIndex}`&&!refs.has(r.key),'Invalid or duplicate source reference');
  const entry=policy.features?.[d.feature];
  guard(entry&&Object.hasOwn(policy.features,d.feature)&&entry.module===d.module&&['launch','later'].includes(entry.priority),'Missing or inconsistent feature policy');
  guard(Array.isArray(d.steps)&&d.steps.length>0&&d.steps.every(s=>isDeepStrictEqual(s,draftStep(s.id,s.kind,{effect:s.effect,condition:s.condition,secretRef:s.secretRef})))&&new Set(d.steps.map(s=>s.id)).size===d.steps.length,'Invalid or resolved draft steps');
  guard(isDeepStrictEqual(d.blockers,['targets-unresolved','expected-results-unresolved','human-review-required','generic-runner-required']),'Invalid blockers');
  ids.add(d.id);refs.add(r.key);
  if(!groups.has(d.feature))groups.set(d.feature,{id:`${input.app}-${d.feature}`,feature:d.feature,module:d.module,commercialPriority:entry.priority,commercialPriorityStatus:'proposed',roles:[],roleStatus:'unverified',languages:['fr','en'],status:'draft',executionApproved:false,publicationApproved:false,variants:[]});
  groups.get(d.feature).variants.push({draftId:d.id,qaPriority:d.qaPriority,sourceRef:{id:r.id,key:r.key,startIndex:r.startIndex,endIndex:r.endIndex}});
 }
 guard(input.statistics?.drafts===ids.size&&input.statistics.features===groups.size&&input.statistics.executable===0&&Number.isSafeInteger(input.statistics.excluded)&&input.statistics.excluded>=0,'Statistics mismatch');
 const tutorials=[...groups.values()].map(g=>({...g,variants:g.variants.sort((a,b)=>a.draftId.localeCompare(b.draftId,'en')),qaPriority:priorities.find(p=>g.variants.some(v=>v.qaPriority===p)),variantCount:g.variants.length})).sort((a,b)=>Number(a.commercialPriority!=='launch')-Number(b.commercialPriority!=='launch')||a.module.localeCompare(b.module,'en')||a.feature.localeCompare(b.feature,'en'));
 const byModule={},byCommercialPriority={launch:0,later:0},byQaPriority={};
 for(const t of tutorials){byModule[t.module]=(byModule[t.module]??0)+1;byCommercialPriority[t.commercialPriority]++;byQaPriority[t.qaPriority]=(byQaPriority[t.qaPriority]??0)+1;}
 return {version:1,status:'tutorial-catalog-complete',app:input.app,sourceSha256:input.sourceSha256,draftsSha256:hash(raw),executionApproved:false,publicationApproved:false,statistics:{drafts:ids.size,tutorials:tutorials.length,modules:Object.keys(byModule).length,potentialVideos:tutorials.length*2,excluded:input.statistics.excluded,executable:0,byModule,byCommercialPriority,byQaPriority},tutorials,pilot:{id:input.pilot.id,status:'draft',executionApproved:false,publicationApproved:false,excludedFromCommercialCatalog:true}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [source,target,policyPath]=process.argv.slice(2);guard(source,'Usage: node src/recipe/catalog.mjs drafts.json [catalog.json] [policy.json]');guard(statSync(source).size<=32*1024*1024,'Input exceeds size limit');const raw=readFileSync(source);const policy=JSON.parse(readFileSync(policyPath??new URL('../../config/recipe/pedagora-catalog.json',import.meta.url),'utf8'));const result=buildCatalog(raw,policy);const out=resolve(target??`output/${result.app}/tutorial-catalogs/${randomUUID()}/catalog.json`);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({status:result.status,statistics:result.statistics,pilot:result.pilot.id,output:out},null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
