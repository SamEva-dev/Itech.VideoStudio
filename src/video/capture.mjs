import {chromium} from 'playwright';
import {APP,allowed,protectedHome,modeOf} from '../browser/policy.mjs';
import {loadConfig} from '../config.ts';
import {mkdir,writeFile,rm,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {render} from './media.mjs';
import {animatedClick} from './pointer.mjs';
import {createTimeline,buildTimeline} from './timeline.mjs';
let browser,rl,recording,dir,success=false;
const yes=async(q)=>(await rl.question(q+' (oui/non) ')).trim().toLowerCase()==='oui';
const options={viewport:{width:1920,height:1080},deviceScaleFactor:1,locale:'fr-FR',serviceWorkers:'block'};
async function guard(ctx,record=false){await ctx.route('**/*',async r=>{const req=r.request(); const u=new URL(req.url()); if(!allowed(req.url())||(record&&req.isNavigationRequest()&&(u.origin!==APP||!['/accueil','/promotions'].includes(u.pathname.replace(/\/$/,''))))) await r.abort(); else await r.continue();});await ctx.routeWebSocket('**/*',ws=>ws.close());}
try{
 const mode=modeOf(process.argv[2]??'standard');const cfg=loadConfig('config/pedagora.json');if(new URL(cfg.baseUrl).origin!==APP)throw Error('Origine interdite');
 browser=await chromium.launch({headless:false});rl=createInterface({input:stdin,output:stdout});
 const login=await browser.newContext(options);await guard(login);const p=await login.newPage();await p.goto(APP+'/connexion',{waitUntil:'domcontentloaded'});if(mode==='sso')await p.getByRole('button',{name:/SSO/i}).click();
 await rl.question('Connecte-toi au compte DEMO, ouvre Accueil, puis Entrée. Aucun enregistrement en cours. ');
 if(!protectedHome(p.url())||!await yes('Compte et organisation DEMO corrects, aucune donnée privée visible ?'))throw Error('Contexte non confirmé');
 const storageState=await login.storageState();const session=await p.evaluate(()=>Object.fromEntries(Object.entries(sessionStorage))); // mémoire uniquement
 dir=join('output','pedagora','recordings',randomUUID());await mkdir(dir,{recursive:true});
 recording=await browser.newContext({...options,storageState,recordVideo:{dir:join(dir,'raw'),size:{width:1920,height:1080}}});await guard(recording,true);
 await recording.addInitScript(({origin,session})=>{if(location.origin===origin&&sessionStorage.length===0)for(const [k,v] of Object.entries(session))sessionStorage.setItem(k,v);},{origin:APP,session});
 const timeline=createTimeline();const page=await recording.newPage();const video=page.video();await page.goto(APP+'/accueil',{waitUntil:'domcontentloaded'});const menu=page.locator('a[href="/promotions"]:visible').first();await menu.waitFor({timeout:30000});if(!protectedHome(page.url()))throw Error('Session non transférée');
 if(!await yes('Fenêtre enregistrée : accueil DEMO correct, aucun secret ni donnée privée visible ?'))throw Error('Capture refusée');
 timeline.mark('home-ready');await page.waitForTimeout(1500);timeline.mark('navigation-start');await animatedClick(page,menu);await page.waitForURL(u=>u.origin===APP&&u.pathname.replace(/\/$/,'')==='/promotions',{timeout:30000});timeline.mark('promotions-ready');await page.waitForTimeout(3000);timeline.mark('content-end');
 if(!await yes('Liste des promotions visible et exclusivement fictive ?'))throw Error('Résultat non confirmé');
 if(new URL(page.url()).origin!==APP||new URL(page.url()).pathname.replace(/\/$/,'')!=='/promotions')throw Error('Route finale inattendue');
 await recording.close();recording=undefined;const raw=await video.path();const temp=join(dir,'preview.partial.mp4');const info=await render(raw,temp);await rename(temp,join(dir,'preview.mp4'));await rm(join(dir,'raw'),{recursive:true,force:true});
 const events=timeline.snapshot();let timelineStatus='estimated';try{await writeFile(join(dir,'timeline.json'),JSON.stringify(buildTimeline(events,info.durationSeconds),null,2));}catch{timelineStatus='invalid-alignment';await writeFile(join(dir,'timeline-diagnostic.json'),JSON.stringify({events,durationSeconds:info.durationSeconds},null,2));}
 await writeFile(join(dir,'report.json'),JSON.stringify({id:'VID-013-preview',status:'captured-assisted',modeRequested:mode,route:'/promotions',media:info,pointerAnimation:true,timelineStatus,publicationApproved:false},null,2));success=true;console.log('Vidéo de travail : '+join(dir,'preview.mp4'));
}catch{console.error('Capture bloquée ou export échoué. Vérifie la session, les dépendances et les confirmations. Aucun secret journalisé.');process.exitCode=1;}
finally{rl?.close();await recording?.close().catch(()=>{});await browser?.close().catch(()=>{});if(dir&&!success)await rm(dir,{recursive:true,force:true});}
