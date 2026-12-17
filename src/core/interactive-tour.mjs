import {createInterface} from 'node:readline/promises';
import {runPublicTour} from './public-tour.mjs';
export async function interactiveTour({profile,source,signal:externalSignal,onFailure}){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('TOUR_INTERACTIVE_REQUIRED');
 const controller=new AbortController();const signal=externalSignal?AbortSignal.any([externalSignal,controller.signal]):controller.signal;
 let browser,rl;
 try{
 rl=createInterface({input:process.stdin,output:process.stdout});rl.on('SIGINT',()=>controller.abort());
 const yes=async message=>(await rl.question(message+' — taper OUI : ',{signal:signal})).trim()==='OUI';
 const {chromium}=await import('playwright');browser=await chromium.launch({headless:false});
 const result=await runPublicTour({profile,source,browser,signal:signal,onFailure,approve:(kind,step,details)=>yes(kind==='isolated-test'?'Confirmer environnement de test isolé, données fictives uniquement : '+profile.origins.join(', '):kind==='navigate'?'Autoriser navigation vers '+step.url+(step.expectedUrl?' ; destination exacte attendue : '+step.expectedUrl:''):kind==='interaction'?(step.action==='fill-demo'?'Autoriser la saisie de la valeur fictive fixe Demo test dans '+step.target+' (sans soumission ; vérifier absence d’enregistrement automatique)':'Autoriser '+step.action+' sur '+step.target+(step.expectedUrl?' vers '+step.expectedUrl:'')+' (données fictives uniquement; submit-demo peut créer une donnée de test, vérifier avant toute relance)'):kind==='capture'?(details?.attempt===2?'Page rechargée : images précédentes abandonnées. Confirmer à nouveau la page visible sans données privées : ':'Confirmer page visible sans données privées : ')+step.id+(step.action===undefined||step.action==='navigate'?' ; page attendue : '+new URL(step.expectedUrl??step.url).href:''):'Autoriser encodage local : '+step.id),review:async(step,frames)=>{
 console.log(`Capture terminée : ${frames.length} images masquées. Ouverture de la revue locale.`);
 return reviewCapturedFrames(browser,frames,()=>yes('Examiner toutes les images de '+step.id+' dans la fenêtre de revue avant de confirmer leur conservation'));
 }});return result;
 }finally{rl?.close();await browser?.close();}
}

// Build the local review incrementally: avoid a single huge HTML/CDP payload.
// The operator must see every decoded image before any frame is persisted.
export async function reviewCapturedFrames(browser,frames,confirm){
 let ctx,phase='SETUP';
 try{
  ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.abort());await ctx.routeWebSocket('**/*',ws=>ws.close());
  const page=await ctx.newPage();phase='DISPLAY';
  await page.setContent('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>Revue locale</title><style>body{font-family:Arial,sans-serif;background:#111827;color:white;margin:20px}img{display:block;max-width:95vw;height:auto;margin-bottom:20px}</style><h1>Revue locale des images</h1><main></main>');
  for(const [index,frame] of frames.entries()){
   await page.evaluate(async ({index,data})=>{
    const title=document.createElement('p');title.textContent=`Image ${index+1}`;
    const img=document.createElement('img');img.alt=title.textContent;img.src='data:image/png;base64,'+data;
    document.querySelector('main').append(title,img);
    let timer;try{await Promise.race([img.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('decode timeout')),10000);})]);}finally{clearTimeout(timer);}
   },{index,data:frame.toString('base64')});
  }
  await page.bringToFront();phase='CONFIRMATION';
  const accepted=await confirm();if(page.isClosed())throw Error('review closed');return accepted===true;
 }catch{throw Error('SEGMENT_REVIEW_'+phase+'_FAILED');}
 finally{await ctx?.close();}
}
