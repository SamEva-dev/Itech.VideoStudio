// Compatibilité avec l'ancien emplacement : utiliser le moteur audio canonique.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {generateProfile} from '../audio/voices.mjs';
export * from '../audio/voices.mjs';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const profile=JSON.parse(await readFile(process.argv[2]??'config/voices/pedagora.json','utf8'));console.log(await generateProfile({profile}));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
