import {chromium} from 'playwright';
import {APP,allowed,protectedHome,modeOf} from '../browser/policy.mjs';
import {fixture,optionIndex} from '../browser/execute-policy.mjs';
import {loadConfig} from '../config.ts';
import {mkdir,writeFile,rm,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {render} from './media.mjs';
import {animatedClick} from './pointer.mjs';
import {createTimeline} from './timeline.mjs';
import {replayMode,uniqueOption,replayTimeline,replayStatus} from './replay-policy.mjs';
const run=randomUUID(),dir=join('output','pedagora','replays',run),data=fixture(new Date(),run);
const report={id:'VID-013',run,fixture:data,submitted:false,persisted:false,publicationApproved:false};
let browser,recording,rl,completed=false,stage='initialisation';
const opts={viewport:{width:1920,height:1080},deviceScaleFactor:1,locale:'fr-FR',serviceWorkers:'block'};
const routeOK=p=>{const u=new URL(p.url());if(u.origin!==APP||u.pathname.replace(/\/$/,'')!=='/promotions')throw Error('Route inattendue');};
const formOf=p=>p.locator('app-create-promotion-drawer form:visible');
const field=(p,n)=>formOf(p).locator(`[formcontrolname="${n}"]:visible`);
const create=p=>p.locator('section.ecsr-page button.ecsr-primary-action:visible');
const menu=p=>p.locator('a[href="/promotions"]:visible').first();
const options=async(p,n)=>{const s=field(p,n);await s.locator('option:not([value=""]):not([disabled])').first().waitFor({state:'attached'});return s.locator('option').evaluateAll(os=>os.filter(o=>o.value&&!o.disabled).map(o=>({value:o.value,label:o.textContent.trim()})));};
async function guard(ctx,record=false){await ctx.route('**/*',async r=>{const q=r.request(),u=new URL(q.url());if(!allowed(q.url())||(record&&q.isNavigationRequest()&&(u.origin!==APP||!['/accueil','/promotions'].includes(u.pathname.replace(/\/$/,'')))))return r.abort();return r.continue();});await ctx.routeWebSocket('**/*',ws=>ws.close());}
const confirm=async text=>{if((await rl.question(text+' (oui/non) ')).trim().toLowerCase()!=='oui')throw Error('Non confirmé');};
try{
 const mode=modeOf(process.argv[2]??'standard'),kind=replayMode(process.argv[3]);report.modeRequested=mode;report.replayMode=kind;
 if(new URL(loadConfig('config/pedagora.json').baseUrl).origin!==APP)throw Error('Origine');
 await mkdir(dir,{recursive:true});rl=createInterface({input:stdin,output:stdout});browser=await chromium.launch({headless:false});
 const login=await browser.newContext(opts);await guard(login);const p=await login.newPage();await p.goto(APP+'/connexion',{waitUntil:'domcontentloaded'});if(mode==='sso')await p.getByRole('button',{name:/SSO/i}).click();
 await rl.question('Connexion DEMO, sélection du contexte, ouvrir Accueil puis Entrée. Pas de capture. ');
 if(!protectedHome(p.url()))throw Error('Accueil absent');await confirm('Compte, organisation, site, formation et données exclusivement fictifs ?');
 stage='preflight';await menu(p).click();await create(p).waitFor();routeOK(p);await create(p).click();await formOf(p).waitFor();
 const choices={};for(const n of ['referentialVersionId','managerUserId']){const os=await options(p,n);os.forEach((o,i)=>console.log(`${i+1}. ${o.label}`));choices[n]=os[optionIndex((await rl.question(`Choisir ${n} DEMO : `)).trim(),os.length)].value;}
 await confirm('Les choix sont fictifs et adaptés au contexte ?');
 if(kind==='commit')await confirm('As-tu vérifié les écritures précédentes non confirmées et autorises-tu UNE nouvelle création DEMO STAGING ?');
 await p.goto(APP+'/accueil',{waitUntil:'domcontentloaded'});await menu(p).waitFor();if(!protectedHome(p.url()))throw Error('Accueil absent');
 const storageState=await login.storageState(),session=await p.evaluate(()=>Object.fromEntries(Object.entries(sessionStorage)));
 stage='capture';recording=await browser.newContext({...opts,storageState,recordVideo:{dir:join(dir,'raw'),size:{width:1920,height:1080}}});await guard(recording,true);
 await recording.addInitScript(({origin,session})=>{if(location.origin===origin&&sessionStorage.length===0)for(const [k,v] of Object.entries(session))sessionStorage.setItem(k,v);},{origin:APP,session});
 const timeline=createTimeline(),page=await recording.newPage(),video=page.video();await page.goto(APP+'/accueil',{waitUntil:'domcontentloaded'});await menu(page).waitFor();if(!protectedHome(page.url()))throw Error('Session non transférée');await confirm('Fenêtre enregistrée : contexte DEMO identique, aucune donnée privée ni erreur bloquante ?');
 timeline.mark('navigation');await animatedClick(page,menu(page));await create(page).waitFor();routeOK(page);await page.waitForTimeout(1000);
 timeline.mark('form');await animatedClick(page,create(page));await formOf(page).waitFor();
 const name=field(page,'name');await animatedClick(page,name);await name.fill('');await name.pressSequentially(data.name,{delay:35});
 for(const n of Object.keys(choices)){routeOK(page);await field(page,n).selectOption({value:uniqueOption(await options(page,n),choices[n])});await page.waitForTimeout(500);}
 for(const [n,v] of Object.entries({startDate:data.startDate,endDate:data.endDate,studentCount:String(data.capacity)})){await field(page,n).fill(v);await page.waitForTimeout(500);}
 for(const [n,v] of Object.entries({name:data.name,...choices,startDate:data.startDate,endDate:data.endDate,studentCount:String(data.capacity)}))if(await field(page,n).inputValue()!==v)throw Error('Champ non confirmé');
 routeOK(page);
 if(kind==='commit'){
  const row=page.getByRole('heading',{level:2,name:data.name,exact:true});if(await row.count())throw Error('Doublon');
  const submit=formOf(page).locator('button[type="submit"]');await submit.click({trial:true});
  await confirm('Formulaire et contexte enregistrés corrects ? Confirmer le clic unique de création.');routeOK(page);
  await writeFile(join(dir,'intent.json'),JSON.stringify({run,id:report.id,fixture:data},null,2),{flag:'wx'});
  timeline.mark('submit');report.submitted=true;stage='verification';await animatedClick(page,submit);await formOf(page).waitFor({state:'hidden',timeout:30000});await row.waitFor({timeout:30000});if(await row.count()!==1)throw Error('Résultat ambigu');
  timeline.mark('result');await page.waitForTimeout(1800);await page.reload({waitUntil:'domcontentloaded'});await row.waitFor({timeout:30000});routeOK(page);if(await row.count()!==1)throw Error('Persistance ambiguë');await page.waitForTimeout(1800);timeline.mark('end');await confirm('Après actualisation, contexte DEMO inchangé et résultat correct ?');report.persisted=true;
 }else{timeline.mark('review');await page.waitForTimeout(2500);timeline.mark('end');}
 stage='export';await recording.close();recording=undefined;const tmp=join(dir,'preview.partial.mp4');report.media=await render(await video.path(),tmp);await rename(tmp,join(dir,'preview.mp4'));
 try{await writeFile(join(dir,'timeline.json'),JSON.stringify(replayTimeline(timeline.snapshot(),report.media.durationSeconds,kind),null,2));report.timelineStatus='estimated';}catch{report.timelineStatus='invalid-alignment';await writeFile(join(dir,'timeline-diagnostic.json'),JSON.stringify({events:timeline.snapshot(),durationSeconds:report.media.durationSeconds},null,2));}
 completed=true;
}catch{report.blockedAt=stage;process.exitCode=1;console.error('Rejeu interrompu : '+stage+'. Si soumis, contrôler la liste avant toute relance.');}
finally{rl?.close();await recording?.close().catch(()=>{});await browser?.close().catch(()=>{});await mkdir(dir,{recursive:true});await rm(join(dir,'raw'),{recursive:true,force:true});if(!completed){await rm(join(dir,'preview.partial.mp4'),{force:true});await rm(join(dir,'preview.mp4'),{force:true});}report.status=replayStatus(report.replayMode,report.submitted,report.persisted,completed);await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));console.log(dir+' | '+report.status);}
