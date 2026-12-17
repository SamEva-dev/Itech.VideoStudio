import {createInterface} from 'node:readline/promises';
import {renderVerifiedPackage} from '../src/core/render-package.mjs';
try{
 const [dir,format='16:9',profileFile]=process.argv.slice(2);if(!dir||!process.stdin.isTTY||!process.stdout.isTTY)throw Error('INTERACTIVE_REQUIRED');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{const result=await renderVerifiedPackage({dir,format,profileFile,approve:async()=>await rl.question('Confirmer la revue des médias et du profil graphique (OUI) : ')==='OUI'});console.log(JSON.stringify(result,null,2));}finally{rl.close();}
}catch(e){console.error('RENDER_PACKAGE_FAILED',e?.message);process.exitCode=1;}
