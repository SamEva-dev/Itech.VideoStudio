import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
const heading = /^heading\s*([1-9])$/i;
const identifier = /^([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+[A-Z]?)\s*\|\s*(.+)$/;
const step = /^\s*(Given|When|Then|And|But)\s+(.+)$/i;
export function extractRecipe(input) {
  if(input?.version!==1 || input.status!=='recipe-import-complete' || !Array.isArray(input.blocks) || !/^[a-f0-9]{64}$/i.test(input.source?.sha256??'')) throw new Error('Invalid recipe import');
  const scenarios=[], issues=[], headings={}; let active=null, previous=0;
  function close(end) {
    if(!active)return;
    active.source.endIndex=end;
    const missing=['given','when','then'].filter(k=>!active.steps.some(s=>s.keyword===k));
    if(missing.length)issues.push({type:'missing-keywords',key:active.key,missing});
    scenarios.push(active);active=null;
  }
  for(const block of input.blocks){
    const index=block.sourceIndex;
    if(!Number.isInteger(index)||index<=previous)throw new Error('Invalid source index order'); previous=index;
    if(block.type==='table'){if(active)active.tableReferences.push(index);continue;}
    if(block.type!=='paragraph'||typeof block.text!=='string')throw new Error('Invalid block');
    const text=block.text.trim(), h=heading.exec(block.style??'');
    if(h){close(index-1);const level=Number(h[1]);for(const k of Object.keys(headings))if(Number(k)>=level)delete headings[k];
      const m=identifier.exec(text);
      if(m&&level>=2){active={key:`${m[1]}@${index}`,id:m[1],title:m[2],sectionPath:Object.values(headings),source:{startIndex:index,endIndex:index},steps:[],preconditions:[],expectedResults:[],metadata:[],other:[],tableReferences:[],executionApproved:false,publicationApproved:false};}
      else {headings[level]=text;if(level>=3&&text.includes('|'))issues.push({type:'unrecognized-heading',sourceIndex:index});}continue;
    }
    if(!active)continue;
    for(const [offset,line] of block.text.split(/\r?\n/).entries()){
      const value=line.trim();if(!value)continue;const ref={sourceIndex:index,line:offset+1}; const m=step.exec(value);
      if(m){const keyword=m[1].toLowerCase();const prior=active.steps.at(-1);const phase=['and','but'].includes(keyword)?prior?.phase??null:keyword;active.steps.push({...ref,keyword,phase,text:m[2]});if(!phase)issues.push({type:'orphan-continuation',key:active.key,...ref});continue;}
      const item={...ref,text:value};
      if(/^préconditions?\s*:/i.test(value))active.preconditions.push(item);
      else if(/^(résultat(?:s)? observable(?:s)?|résultat(?:s)? attendu(?:s)?|attendu)\s*:/i.test(value))active.expectedResults.push(item);
      else if(/^(priorité|type|environnement|rôle|variante|dépendance|preuve|verdict|statut)/i.test(value))active.metadata.push(item);
      else active.other.push(item);
    }
  }close(previous);
  const counts=new Map();for(const s of scenarios)counts.set(s.id,(counts.get(s.id)??0)+1);
  for(const [id,count] of counts)if(count>1)issues.push({type:'duplicate-id',id,count});
  return {version:1,status:'recipe-extraction-complete',source:input.source,classification:'restricted-qa-source',executionApproved:false,publicationApproved:false,statistics:{scenarios:scenarios.length,uniqueIds:counts.size,completeGwt:scenarios.filter(s=>['given','when','then'].every(k=>s.steps.some(x=>x.keyword===k))).length,steps:scenarios.reduce((n,s)=>n+s.steps.length,0),issues:issues.length},issues,scenarios};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const source=process.argv[2];if(!source)throw new Error('Usage: node src/recipe/extract.mjs recipe.json [scenarios.json]');const out=resolve(process.argv[3]??`output/pedagora/recipe-scenarios/${randomUUID()}/scenarios.json`);const raw=readFileSync(source);if(raw.length>32*1024*1024)throw new Error('Input exceeds size limit');const result=extractRecipe(JSON.parse(raw.toString('utf8')));result.importSha256=createHash('sha256').update(raw).digest('hex');mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({status:result.status,statistics:result.statistics,output:out},null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
