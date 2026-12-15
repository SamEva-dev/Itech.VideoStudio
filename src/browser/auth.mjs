import { chromium } from 'playwright';
import { APP, allowed, protectedHome, modeOf } from './policy.mjs';
import { loadConfig } from '../config.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
let browser, rl;
try {
 const mode=modeOf(process.argv[2] ?? 'standard');
 const config=loadConfig('config/pedagora.json');
 if(new URL(config.baseUrl).origin!==APP) throw Error('Origine staging Pedagora non autorisée');
 browser=await chromium.launch({headless:false});
 const context=await browser.newContext({viewport:{width:1920,height:1080},locale:'fr-FR',serviceWorkers:'block'});
 await context.route('**/*',async route=>{if(allowed(route.request().url())) await route.continue(); else await route.abort();});
 // Block websocket traffic until a reviewed allowlist is available.
 await context.routeWebSocket('**/*', ws=>ws.close());
 const page=await context.newPage();
 await page.goto(APP+'/connexion',{waitUntil:'domcontentloaded',timeout:45000});
 const email=page.locator('input[formcontrolname="email"]:visible');
 await email.waitFor({state:'visible',timeout:30000});
 if(mode==='sso') {
  await page.getByRole('button',{name:/SSO/i}).click();
  console.log('SSO : termine la connexion AuthGate et sélectionne ton organisation de démonstration si nécessaire.');
 } else {
  console.log('Standard : renseigne le compte de démonstration dans le formulaire, puis sélectionne ton organisation si nécessaire. Ne clique pas sur SSO.');
 }
 console.log('Aucun identifiant enregistré. Aucun enregistrement vidéo.');
 rl=createInterface({input:stdin,output:stdout});
 await rl.question('Une fois connecté, ouvre Accueil puis appuie sur Entrée ici. ');
 if(!protectedHome(page.url())) throw Error('Accueil non atteint : session non confirmée.');
 // Reload the protected page to distinguish a transient redirect from an established session.
 await page.reload({waitUntil:'domcontentloaded',timeout:45000});
 await page.locator('a[href="/promotions"]:visible, a[href="/stagiaires"]:visible, a[href="/planning"]:visible').first().waitFor({state:'visible',timeout:30000});
 if(!protectedHome(page.url())) throw Error('Redirection après rechargement : session non confirmée.');
 const confirmation=await rl.question('Vérifie visuellement le compte et le contexte DEMO. Confirmer (oui/non) : ');
 if(confirmation.trim().toLowerCase()!=='oui') throw Error('Contexte non confirmé.');
 await mkdir('output/pedagora/auth',{recursive:true});
 const result={modeRequested:mode,modeVerifiedBy:'operator',protectedRoute:'/accueil',contextConfirmedByOperator:true,status:'passed-assisted',timestamp:new Date().toISOString()};
 const target=`output/pedagora/auth/${mode}-${Date.now()}.json`;
 await writeFile(target,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log('OK : session assistée vérifiée. Rapport : '+target);
} catch { console.error('Échec ou blocage de la vérification. Vérifie la page, les origines staging et le profil autorisé. Aucun secret journalisé.'); process.exitCode=1; }
finally {rl?.close(); await browser?.close();}
