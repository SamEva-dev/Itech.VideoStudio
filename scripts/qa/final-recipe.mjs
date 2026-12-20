// Local, non-deploying release evidence. No credentials, real accounts or network jobs.
import {spawnSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {withoutAgentSecrets} from '../../src/core/child-environment.mjs';
import {checkRelease} from '../check-release.mjs';
const engine=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const ui=resolve(engine,'../Itech.VideoStudio.UI'),api=resolve(engine,'../Itech.VideoStudio.API');
export function nodeResult(status,output) {
 const counts=Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(k=>[k,Number(output.match(new RegExp('(?:^|\\n)(?:ℹ\\s+|#\\s+)'+k+' (\\d+)'))?.[1]??NaN)]));
 const valid=Object.values(counts).every(Number.isFinite)&&counts.tests>0;
 return {status:status!==0||!valid||counts.fail||counts.cancelled?'failed':counts.skipped||counts.todo?'partial':'passed',...counts};
}
const base=withoutAgentSecrets();
delete base.IVS_TEST_CONNECTION_STRING;
delete base.IVS_TEST_PLAYWRIGHT_MODULE;
function run(exe,args,cwd,env=base,timeout=600000){
 const r=spawnSync(exe,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:32*1024*1024,windowsHide:true});
 return {code:r.status,output:(r.stdout??'')+'\n'+(r.stderr??'')};
}
function suite(cwd,suffix,extraEnv=base,filter=()=>true){
 const files=readdirSync(join(cwd,'tests')).filter(x=>x.endsWith(suffix)&&filter(x)).sort().map(x=>join('tests',x));
 if(!files.length)return {status:'blocked',reason:'NO_TEST_FILES'};
 const result=run(process.execPath,['--experimental-strip-types','--test','--test-concurrency=2','--test-reporter=spec',...files],cwd,extraEnv);
 const summary=nodeResult(result.code,result.output);
 if(extraEnv.IVS_TEST_PLAYWRIGHT_MODULE&&summary.status==='failed'&&/Executable doesn.t exist|browserType.launch:[^\n]*executable/i.test(result.output))return {...summary,reason:'BROWSER_EXECUTABLE_MISSING'};
 return summary;
}
export function recipe({installed=false,browser=false}={}){
 const checks={};
 const integrity=run(process.execPath,['scripts/preflight.mjs','--sources','--strict'],engine);
 checks.sourceIntegrity={status:integrity.code===0?'passed':'failed'};
 const release=checkRelease(engine);
 checks.releasePolicy={status:release.issues.length?'failed':release.pending.length?'partial':'passed',issues:release.issues,pending:release.pending};
 checks.engine=suite(engine,'.test.ts');
 checks.ui=suite(ui,'.test.mjs');
 checks.angular={status:'blocked',reason:'RUN_WITH_INSTALLED_DEPENDENCIES'};
 checks.dotnet={status:'blocked',reason:'RUN_WITH_INSTALLED_DEPENDENCIES'};
 checks.browser={status:'blocked',reason:'RUN_WITH_BROWSER_FIXTURE'};
 if(installed){
  const ng=join(ui,'node_modules/@angular/cli/bin/ng.js');
  if(existsSync(ng))checks.angular={status:run(process.execPath,[ng,'build','--configuration','development'],ui).code===0?'passed':'failed'};
  if(run('dotnet',['--version'],api,base,15000).code===0){
   const build=run('dotnet',['build','Itech.VideoStudio.slnx','--no-restore'],api);
   const tests=build.code===0?run('dotnet',['test','Itech.VideoStudio.slnx','--no-build','--filter','Category!=PostgreSQL'],api):null;
   checks.dotnet={status:build.code===0&&tests?.code===0?'partial':'failed',reason:'POSTGRESQL_AND_SKIPPED_TESTS_REQUIRE_REVIEW'};
  }
 }
 if(browser){
  try{
   const require=createRequire(join(engine,'package.json'));
   const entry=join(dirname(require.resolve('playwright/package.json')),'index.mjs');
   if(!existsSync(entry))throw Error('PLAYWRIGHT_ESM_MISSING');
   const module=pathToFileURL(entry).href;
   // Re-run exactly the suites with opt-in real browser coverage.
   const files=new Set(readdirSync(join(engine,'tests')).filter(x=>x.endsWith('.test.ts')&&readFileSync(join(engine,'tests',x),'utf8').includes('IVS_TEST_PLAYWRIGHT_MODULE')));
   checks.browser=suite(engine,'.test.ts',{...base,IVS_TEST_PLAYWRIGHT_MODULE:module},x=>files.has(x));
  }catch{checks.browser={status:'blocked',reason:'PLAYWRIGHT_NOT_INSTALLED'};}
 }
 const pendingManual=['WINDOWS_LAUNCHER','POSTGRESQL_MIGRATIONS_AND_TENANT_ISOLATION','OIDC_AND_TEST_ACCOUNT','REAL_APP_LOGIN_REGISTER_AND_MULTI_ORG','MODEL_AND_VOICE_REAL','PRIVATE_EXPORT_REVIEW','DEPENDENCY_AND_LICENSE_REVIEW'];
 return {channel:'development',checks,pendingManual,stableEligible:false,publicationApproved:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2);
  if(args.some(x=>!['--installed','--browser'].includes(x)))throw Error('INVALID_ARGUMENT');
  const result=recipe({installed:args.includes('--installed'),browser:args.includes('--browser')});
  console.log(JSON.stringify(result,null,2));
  process.exitCode=Object.values(result.checks).some(x=>x.status==='failed')?1:2;
 }catch{console.error('FINAL_RECIPE_FAILED');process.exitCode=1;}
}
