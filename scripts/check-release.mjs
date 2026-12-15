import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export function checkRelease(root=process.cwd()) {
 const issues=[]; const read=(p)=>JSON.parse(readFileSync(join(root,p),'utf8'));
 const pkg=read('package.json'), meta=read('docs/release/baseline.json');
 if(pkg.private!==true)issues.push('PACKAGE_NOT_PRIVATE');
 if(meta.channel!=='development'||meta.publicationApproved!==false||meta.stable!==false)issues.push('BASELINE_POLICY');
 if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(pkg.version))issues.push('PACKAGE_VERSION');
 const pending=[];
 if(!existsSync(join(root,'package-lock.json')))pending.push('NODE_LOCK_MISSING');
 else { const lock=read('package-lock.json'); if(lock.name!==pkg.name||lock.version!==pkg.version||lock.packages?.['']?.version!==pkg.version)issues.push('NODE_LOCK_MISMATCH'); }
 if(!pkg.dependencies?.playwright&&!pkg.devDependencies?.playwright)pending.push('PLAYWRIGHT_NOT_DECLARED');
 for(const platform of ['windows','linux']){const path=join(root,`requirements-tts.${platform}.lock.txt`); if(!existsSync(path)){pending.push(`PYTHON_${platform.toUpperCase()}_LOCK_MISSING`);continue;} const lines=readFileSync(path,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim()&&!x.startsWith('#')); if(!lines.length||lines.some(x=>!(/^[A-Za-z0-9_.-]+==[A-Za-z0-9][A-Za-z0-9.+!_-]*$/).test(x)))issues.push(`PYTHON_${platform.toUpperCase()}_LOCK_INVALID`); }
 return {status:issues.length?'blocked':'development-check-passed',issues,pending,stableEligible:false,publicationApproved:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){try{const r=checkRelease();console.log(JSON.stringify(r,null,2));process.exitCode=r.issues.length?1:0;}catch{console.error('RELEASE_CHECK_FAILED');process.exitCode=1;}}
