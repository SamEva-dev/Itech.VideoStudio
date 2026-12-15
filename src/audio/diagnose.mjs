import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const paths = ['kokoro.mjs','voices.mjs','kokoro_worker.py','voices_worker.py','../../config/voices/pedagora.json','../../requirements-tts.txt'];
let ok=true;
for(const name of paths){const url=new URL(name,import.meta.url);try{await access(url);console.log('OK | '+fileURLToPath(url));}catch(e){ok=false;console.error('ERREUR | '+fileURLToPath(url)+' | '+e.code);}}
try{const k=await import('./kokoro.mjs');const v=await import('./voices.mjs');for(const name of ['MODEL','samples','inspectWav'])if(!(name in k))throw Error('Export absent: '+name);for(const name of ['validateProfile','generateProfile','batchBackend'])if(typeof v[name]!=='function')throw Error('Export absent: '+name);v.validateProfile(JSON.parse(await readFile(new URL('../../config/voices/pedagora.json',import.meta.url),'utf8')));console.log('OK | Imports et profil FR/EN');}catch(e){ok=false;console.error(e.stack??e);}
if(!ok)process.exitCode=1;
