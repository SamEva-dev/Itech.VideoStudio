import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const normalize=name=>name.toLowerCase().replace(/[-_.]+/g,'-');
const lines=text=>text.replace(/^\uFEFF/,'').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
const pin=/^([A-Za-z0-9_.-]+)==([A-Za-z0-9][A-Za-z0-9.+!_-]*)$/;
export function validatePythonLock(lockText,requirementsText){
 const found=new Map(),issues=[];
 for(const line of lines(lockText)){
  const match=pin.exec(line);
  if(!match){issues.push('INVALID');continue;}
  const name=normalize(match[1]);
  if(found.has(name))issues.push('DUPLICATE');
  found.set(name,match[2]);
 }
 if(!found.size)issues.push('INVALID');
 // Current requirements contract: project name, optional extras, optional exact pin.
 for(const line of lines(requirementsText)){
  const match=/^([A-Za-z0-9_.-]+)(?:\[[A-Za-z0-9_,.-]+\])?(?:==([A-Za-z0-9][A-Za-z0-9.+!_-]*))?$/.exec(line);
  if(!match){issues.push('REQUIREMENTS_UNSUPPORTED');continue;}
  const actual=found.get(normalize(match[1]));
  if(!actual)issues.push('REQUIRED_PACKAGE_MISSING');
  else if(match[2]&&actual!==match[2])issues.push('REQUIRED_PIN_MISMATCH');
 }
 return [...new Set(issues)];
}
const same=(a,b)=>JSON.stringify(Object.entries(a??{}).sort())===JSON.stringify(Object.entries(b??{}).sort());
export function checkRelease(root=process.cwd()) {
 const issues=[]; const read=(p)=>JSON.parse(readFileSync(join(root,p),'utf8'));
 const pkg=read('package.json'), meta=read('docs/release/baseline.json');
 if(pkg.private!==true)issues.push('PACKAGE_NOT_PRIVATE');
 if(meta.channel!=='development'||meta.publicationApproved!==false||meta.stable!==false)issues.push('BASELINE_POLICY');
 if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(pkg.version))issues.push('PACKAGE_VERSION');
 const pending=[];
 if(!existsSync(join(root,'package-lock.json')))pending.push('NODE_LOCK_MISSING');
 else { const lock=read('package-lock.json'),entry=lock.packages?.['']; if(lock.name!==pkg.name||lock.version!==pkg.version||entry?.version!==pkg.version||entry?.name!==pkg.name||!same(pkg.dependencies,entry?.dependencies)||!same(pkg.devDependencies,entry?.devDependencies)||!same(pkg.optionalDependencies,entry?.optionalDependencies))issues.push('NODE_LOCK_MISMATCH'); }
 if(!pkg.dependencies?.playwright&&!pkg.devDependencies?.playwright)pending.push('PLAYWRIGHT_NOT_DECLARED');
 const requirementsPath=join(root,'requirements-tts.txt');
 const requirements=existsSync(requirementsPath)?readFileSync(requirementsPath,'utf8'):null;
 if(requirements===null)issues.push('PYTHON_REQUIREMENTS_MISSING');
 for(const platform of ['windows','linux']){
  const prefix=`PYTHON_${platform.toUpperCase()}_LOCK_`,path=join(root,`requirements-tts.${platform}.lock.txt`);
  if(!existsSync(path)){pending.push(prefix+'MISSING');continue;}
  for(const code of validatePythonLock(readFileSync(path,'utf8'),requirements??''))issues.push(prefix+code);
 }
 return {status:issues.length?'blocked':'development-check-passed',issues,pending,stableEligible:false,publicationApproved:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){try{const r=checkRelease();console.log(JSON.stringify(r,null,2));process.exitCode=r.issues.length?1:0;}catch{console.error('RELEASE_CHECK_FAILED');process.exitCode=1;}}
