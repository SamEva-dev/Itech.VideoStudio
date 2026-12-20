import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const config = new Set(['config/pedagora.json','config/branding/pedagora.json','config/branding/locaguest.json','config/branding/mobione.json','config/branding/vps-control-center.json','config/voices/pedagora.json','config/voices/default.json','config/pilots/pedagora.template.json','config/recipe/pedagora-catalog.json','config/recipe/pedagora-classification.json']);
const examples = new Set(['examples/core/client-auth.example.json','examples/core/client-project.example.json','examples/core/public-project.example.json','examples/core/demo-brand.json','examples/core/narration-facts.json','examples/core/synthetic-scenes.json','examples/core/independent-fixture.mjs','examples/core/assets/demo-logo.png']);
const rootFiles = new Set(['LICENSE','engine-dependencies.json','scripts/agent/Start-Agent.cmd','scripts/agent/Unblock-Agent.cmd','src/agent/protected-context.png','.gitignore','README.md','CHANGELOG.md','docs/release/baseline.json','package.json','package-lock.json','requirements-tts.txt','requirements-tts.windows.lock.txt','requirements-tts.linux.lock.txt','.gitattributes']);
export function allowedPath(p){
 if(typeof p!=='string'||p.includes('\\')||p.split('/').some(x=>!x||x==='.'||x==='..')||/[\x00-\x1f\x7f]/.test(p))return false;
 if(p==='output/.gitkeep')return true;
 if(/(?:^|\/)(?:private|local|output|artifacts|node_modules|\.env[^/]*|\.venv[^/]*|__pycache__)(?:\/|$)/i.test(p)||/\.(?:local|pilot|secret|secrets)\.json$/i.test(p))return false;
 return rootFiles.has(p)||config.has(p)||examples.has(p)||['sources/.gitkeep','sources/briefs/VID-013.json','output/.gitkeep','branding/.gitkeep','scenarios/.gitkeep'].includes(p)||/^(?:CORE|VIDEO|HOTFIX)-[A-Z0-9-]+\.md$/.test(p)||/^(?:src|scripts|tests)\/[\w./-]+\.(?:mjs|ts|py|ps1)$/.test(p)||/^docs\/[\w./-]+\.md$/.test(p)||/^\.github\/workflows\/[\w-]+\.ya?ml$/.test(p);
}
export function secretKinds(s){
 const rules=[['private-key',/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],['aws-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],['jwt',/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],['credential-url',/https?:\/\/[^\s/:@"']+:[^\s/@"']+@[^\s/"']+/],['literal-credential',/["'](?:password|client_secret|api[_-]?key|access[_-]?token|refresh[_-]?token)["']\s*:\s*["'][^"'\r\n]{8,}["']/i]];
 return rules.filter(([,r])=>r.test(s)).map(([k])=>k);
}
export function checkRepository(cwd=process.cwd()){
 const git=(args)=>{const r=spawnSync('git',args,{cwd,maxBuffer:16*1024*1024,windowsHide:true});if(r.error||r.status!==0)throw Error('GIT_CHECK_FAILED');return r.stdout;};
 const entries=git(['ls-files','--stage','-z']).toString('utf8').split('\0').filter(Boolean);
 const findings=[];
 for(const entry of entries){const m=/^(\d+) ([a-f0-9]+) (\d)\t([\s\S]+)$/.exec(entry);if(!m){findings.push({code:'INVALID_INDEX_ENTRY'});continue;}const [,mode,oid,stage,path]=m;
 if(stage!=='0'||!['100644','100755'].includes(mode)||!allowedPath(path)){findings.push({path,code:'PATH_OR_MODE_NOT_APPROVED'});continue;}
 const bytes=git(['cat-file','blob',oid]);if(bytes.length>1024*1024){findings.push({path,code:'FILE_TOO_LARGE'});continue;}
 if(path==='examples/core/assets/demo-logo.png'||path==='src/agent/protected-context.png'){const expected=path==='src/agent/protected-context.png'?'c52b5a5ad7efc871e8b201d224631fb430ec9a563389aca3d00777807adcc5c2':'c2473f0c625f8eb7647d7f5972754d76fbadfdf841bd8c9591f524faf682e6a8';if(createHash('sha256').update(bytes).digest('hex')!==expected)findings.push({path,code:'DEMO_ASSET_CHANGED'});continue;}
 if(bytes.includes(0)){findings.push({path,code:'BINARY_NOT_APPROVED'});continue;}
 for(const code of secretKinds(bytes.toString('utf8')))findings.push({path,code});
 }
 return {status:findings.length||!entries.length?'blocked':'index-check-passed',indexedFiles:entries.length,findings,historyChecked:false,manualReviewRequired:true};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){try{const result=checkRepository();console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='index-check-passed'?0:1;}catch{console.error('GIT_CHECK_FAILED: exécuter depuis la racine du dépôt.');process.exitCode=1;}}
