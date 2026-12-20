import {existsSync,lstatSync,readFileSync,realpathSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname,join,resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function inspectSources(base,manifest,{strict=false}={}){
 const errors=[],changed=[],seen=new Set(),canonical=realpathSync(base);
 if(manifest?.version!==1||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Manifeste invalide');
 for(const {path:p,sha256} of manifest.files){
  if(typeof p!=='string'||! /^(?:(?:src|scripts|tests)\/[A-Za-z0-9_./-]+|package(?:-lock)?\.json|requirements-tts\.txt|config\/voices\/default\.json)$/.test(p)||p.split('/').some(x=>!x||x==='.'||x==='..')||seen.has(p)||! /^[a-f0-9]{64}$/.test(sha256))throw Error('Entrée de manifeste invalide');
  seen.add(p);const target=join(canonical,p);
  try{const actual=realpathSync(target),rel=relative(canonical,actual);if(!lstatSync(target).isFile()||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep)||actual!==target){errors.push(p+': fichier non régulier ou redirigé');continue;}
   if(createHash('sha256').update(readFileSync(target)).digest('hex')!==sha256){changed.push(p);if(strict)errors.push(p+': SHA-256 différent');}
  }catch{errors.push(p+': absent ou inaccessible');}
 }
 if(strict){
  // Detect omissions, not just missing files already declared in the manifest.
  const walk=(dir)=>{
   for(const entry of readdirSync(join(canonical,dir),{withFileTypes:true})){
    const p=dir+'/'+entry.name;
    if(entry.isDirectory())walk(p);
    else if(/\.(?:mjs|ts|py|ps1|cmd)$/.test(p)&&!seen.has(p))errors.push(p+': absent du manifeste');
   }
  };
  for(const dir of ['src','scripts','tests'])if(existsSync(join(canonical,dir)))walk(dir);
 }
 return {errors,changed};
}
const run=(exe,args,timeout=15000)=>spawnSync(exe,args,{cwd:root,timeout,windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024});
function npm(install=false){const args=install?['ci','--include=dev','--no-audit','--no-fund']:['ls','--all','--include=dev','--json'];const timeout=install?900000:30000;
 if(process.env.npm_execpath&&existsSync(process.env.npm_execpath))return run(process.execPath,[process.env.npm_execpath,...args],timeout);
 return process.platform==='win32'?run('cmd.exe',['/d','/c',install?'npm ci --include=dev --no-audit --no-fund':'npm ls --all --include=dev --json'],timeout):run('npm',args,timeout);
}
const python=join(root,'.venv-tts',...(process.platform==='win32'?['Scripts','python.exe']:['bin','python']));
function installStep(name,fn){console.log('Installation | '+name);const r=fn();if(r.status!==0)console.error(`ÉCHEC | ${name} (code ${r.status??'indisponible'})`);return r.status===0;}
function pythonReady(){return existsSync(python)&&run(python,['-c','import kokoro, soundfile, misaki, numpy; from kokoro import KPipeline; from importlib.metadata import version; assert version("kokoro")=="0.9.4"'],90000).status===0&&run(python,['-m','pip','check'],30000).status===0;}
async function main(){
 const flags=new Set(process.argv.slice(2));if([...flags].some(x=>!['--sources','--strict','--agent','--install'].includes(x))||(flags.has('--install')&&(flags.has('--sources')||flags.has('--agent'))))throw Error('Usage: preflight.mjs [--sources|--agent|--install] [--strict]');
 const manifest=JSON.parse(readFileSync(join(root,'engine-dependencies.json'),'utf8')),result=inspectSources(root,manifest,{strict:flags.has('--strict')});
 for(const x of result.errors)console.error('MANQUANT/INVALIDE | '+x);
 if(result.changed.length&&!flags.has('--strict'))console.warn('MODIFIÉ | '+result.changed.join(', ')+' (autorisé en développement; --strict pour contrôler la livraison)');
 if(result.errors.length){console.error('Restaurer les sources depuis le ZIP cumulatif. npm ne restaure pas les modules internes.');return 1;}
 console.log(`OK | ${manifest.files.length} fichiers internes contrôlés`);
 const [major,minor]=process.versions.node.split('.').map(Number);if(major<22||(major===22&&minor<16)){console.error('MANQUANT | Node.js >=22.16.0');return 1;}
 if(flags.has('--sources')||(flags.has('--agent')&&process.env.IVS_PRODUCTION_ENABLED!=='1'))return 0;
 let failures=0;const report=(name,ok,detail)=>{console.log(`${ok?'OK':'MANQUANT'} | ${name} | ${detail}`);if(!ok)failures++;};
 const install=flags.has('--install'),pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8')),lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
 const same=(a,b)=>JSON.stringify(Object.entries(a??{}).sort())===JSON.stringify(Object.entries(b??{}).sort());
 if(lock.name!==pkg.name||lock.version!==pkg.version||!same(pkg.dependencies,lock.packages?.['']?.dependencies)||!same(pkg.devDependencies,lock.packages?.['']?.devDependencies)){console.error('INVALIDE | package.json / package-lock.json incohérents');return 1;}
 let npmOk=npm().status===0;if(!npmOk&&install){installStep('npm ci (lockfile)',()=>npm(true));npmOk=npm().status===0;}
 report('npm',npmOk,'arbre déclaré; npm run setup pour installer');
 for(const tool of ['ffmpeg','ffprobe'])report(tool,run(tool,['-version']).status===0,'exécutable dans PATH');
 const req=createRequire(join(root,'package.json'));
 function chromiumReady(){try{const p=req('playwright').chromium.executablePath();return existsSync(p)&&lstatSync(p).isFile();}catch{return false;}}
 let browser=chromiumReady();if(!browser&&install&&npmOk){installStep('Chromium Playwright',()=>run(process.execPath,[join(root,'node_modules','playwright','cli.js'),'install','chromium'],900000));browser=chromiumReady();}
 report('Chromium Playwright',browser,'binaire présent; lancement non testé');
 if(!flags.has('--agent')||process.env.IVS_REVIEWED_NARRATION_ENABLED==='1'||process.env.IVS_FUNCTIONAL_VOICE_ENABLED==='1'){
  let ready=pythonReady();if(!ready&&install){if(!existsSync(python)){const py=process.platform==='win32'?'py':'python3';const args=process.platform==='win32'?['-3.12','-m','venv','.venv-tts']:['-m','venv','.venv-tts'];installStep('venv Python',()=>run(py,args,120000));}if(existsSync(python)){installStep('Kokoro Python',()=>run(python,['-m','pip','install','-r','requirements-tts.txt'],1200000));ready=pythonReady();}}
  report('Kokoro Python',ready,'venv .venv-tts, imports et pip check; inférence non testée');
 }
 try{const u=new URL(process.env.IVS_OLLAMA_URL??'http://127.0.0.1:11434');if(u.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();const r=await fetch(new URL('/api/tags',u),{signal:AbortSignal.timeout(4000),redirect:'error'});if(!r.ok)throw Error();const d=await r.json();report('Ollama',Array.isArray(d.models)&&d.models.some(m=>typeof(m.name??m.model)==='string'&&(m.name??m.model).length>0),'API locale et au moins un modèle; affectation et inférence non testées');}catch{report('Ollama',false,'démarrer Ollama local et installer un modèle choisi');}
 console.log(failures?`Préflight incomplet : ${failures} contrôle(s) en échec.`:'Préflight réussi (présence, pas recette de production).');return failures?1:0;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){try{process.exitCode=await main();}catch(e){console.error('Préflight arrêté : '+(e?.message??'erreur'));process.exitCode=1;}}
