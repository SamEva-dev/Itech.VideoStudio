// Offline readiness gate; does not establish actual isolation or selector correctness.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateCliProfile} from './production-cli.mjs';
import {APP,AUTH,API} from '../browser/policy.mjs';
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
export function preflight(p){
 const blockers=[];const a=p?.authProfile;
 if(!exact(p,['version','scenarioId','publicationApproved','authProfile','voiceProfile','extraMasks'])||!exact(a,['environment','mode','emailVerification','origins','urls','markers'])||!exact(a?.urls,['register','login','protected'])||!exact(a?.markers,['registrationSuccess','loginForm','protectedMarker','ssoButton'])) blockers.push('PROFILE_SHAPE_INVALID');
 if(!Array.isArray(a?.origins)||a.origins.length!==3||new Set(a.origins).size!==3||![APP,AUTH,API].every(x=>a.origins.includes(x)))blockers.push('STAGING_ORIGINS_INVALID');
 if(p?.scenarioId!=='vid-auth-001'||a?.mode!=='sso')blockers.push('PILOT_ID_OR_MODE_INVALID');
 if(a?.emailVerification!=='disabled')blockers.push('EMAIL_MODE_INVALID');
 if(a?.urls?.login!==APP+'/connexion'||a?.urls?.protected!==APP+'/accueil')blockers.push('KNOWN_ROUTES_CHANGED');
 const reg=a?.urls?.register;
 if(typeof reg!=='string'||!reg.trim())blockers.push('REGISTER_ROUTE_UNVERIFIED');
 else {try{const u=new URL(reg);if(u.origin!==APP||u.username||u.password||u.search||u.hash||u.pathname==='/'||[a.urls.login,a.urls.protected].includes(u.href))throw Error();}catch{blockers.push('REGISTER_ROUTE_INVALID');}}
 for(const k of ['registrationSuccess','loginForm','protectedMarker','ssoButton'])if(typeof a?.markers?.[k]!=='string'||!a.markers[k].trim())blockers.push('MARKER_MISSING_'+k);
 if(a?.markers?.registrationSuccess&&a.markers.registrationSuccess===a.markers.loginForm)blockers.push('REGISTRATION_PROOF_AMBIGUOUS');
 try{validateCliProfile(p);}catch{blockers.push('CLI_PROFILE_INVALID');}
 return {status:blockers.length?'profile-blocked':'profile-static-check-passed',blockers,executionApproved:false,publicationApproved:false,liveChecksPerformed:false,requiredManualChecks:['dedicated-environment-independent-of-panda','register-route-and-all-markers','account-specific-registration-proof','email-verification-disabled','demo-account-and-context','privacy-masks-and-visible-content','authgate-logout-and-sso']};
}
export async function prepare(p,target,approval){const r=preflight(p);if(r.blockers.length||approval!=='--reviewed-pilot-profile')throw Error('PILOT_NOT_READY');await mkdir(dirname(resolve(target)),{recursive:true});await writeFile(target,JSON.stringify(p,null,2)+'\n',{flag:'wx',mode:0o600});return r;}
export async function main(args){const [cmd,source,target,approval]=args;if(!source||!((cmd==='check'&&args.length===2)||(cmd==='prepare'&&args.length===4)))throw Error('USAGE_INVALID');const p=JSON.parse((await readFile(source,'utf8')).replace(/^\uFEFF/,''));const r=cmd==='check'?preflight(p):await prepare(p,target,approval);console.log(JSON.stringify(r,null,2));return r.blockers.length?2:0;}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{process.exitCode=await main(process.argv.slice(2));}catch{console.error('PILOT_PREFLIGHT_FAILED');process.exitCode=1;}}
