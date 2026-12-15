import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {runPublicTour,validatePublicTour} from '../src/core/public-tour.mjs';
import {scenarioTour} from '../src/core/scenario-tour.mjs';
let browser,rl;const controller=new AbortController();const stop=()=>controller.abort();process.on('SIGINT',stop);
try{
 if(!process.stdin.isTTY||!process.stdout.isTTY||!(process.argv.length===3||(process.argv.length===4&&process.argv[2]==='--scenario')))throw Error('TOUR_INTERACTIVE_REQUIRED');
 const fromScenario=process.argv[2]==='--scenario';
 const raw=JSON.parse((await readFile(process.argv[fromScenario?3:2],'utf8')).replace(/^\uFEFF/,''));
 const {profile,source}=fromScenario?scenarioTour(raw):{profile:validatePublicTour(raw),source:undefined};
 rl=createInterface({input:process.stdin,output:process.stdout});rl.on('SIGINT',stop);
 const yes=async message=>(await rl.question(message+' — taper OUI : ',{signal:controller.signal})).trim()==='OUI';
 const {chromium}=await import('playwright');browser=await chromium.launch({headless:false});
 const result=await runPublicTour({profile,source,browser,signal:controller.signal,approve:(kind,step)=>yes(kind==='isolated-test'?'Confirmer environnement de test isolé, données fictives uniquement : '+profile.origins.join(', '):kind==='navigate'?'Autoriser navigation vers '+step.url:kind==='interaction'?'Autoriser '+step.action+' sur '+step.target+(step.expectedUrl?' vers '+step.expectedUrl:'')+' (données fictives, aucune modification métier)':kind==='capture'?'Confirmer page visible sans données privées : '+step.id:'Autoriser encodage local : '+step.id),review:async(step,frames)=>{
 const ctx=await browser.newContext({serviceWorkers:'block'});try{await ctx.route('**/*',r=>r.abort());await ctx.routeWebSocket('**/*',ws=>ws.close());const page=await ctx.newPage();await page.setContent('<meta charset="utf-8"><h1>Revue locale des images</h1>'+frames.map((b,i)=>`<p>Image ${i+1}</p><img style="max-width:95vw" src="data:image/png;base64,${b.toString('base64')}">`).join(''));await page.bringToFront();return await yes('Examiner toutes les images de '+step.id+' dans la fenêtre de revue avant de confirmer leur conservation');}finally{await ctx.close();}
 }});console.log(JSON.stringify(result,null,2));
}catch(e){console.error(/^TOUR_[A-Z_]+$|^SEGMENT_[A-Z_]+$|^CAPTURE_[A-Z_]+$/.test(e?.message??'')?e.message:'TOUR_FAILED');process.exitCode=1;}finally{rl?.close();await browser?.close();process.off('SIGINT',stop);}
