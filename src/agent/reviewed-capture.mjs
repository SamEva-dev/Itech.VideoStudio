import {scenarioTour} from '../core/scenario-tour.mjs';
import {interactiveTour} from '../core/interactive-tour.mjs';
import {verifyTour} from '../core/verify-tour.mjs';
import {join} from 'node:path';
import {prepareNarrationInput} from './prepare-narration-input.mjs';
export async function reviewedCapture(bundle,signal,runId,env=process.env){
 if(!process.stdin.isTTY||!process.stdout.isTTY||signal.aborted)throw Error('TOUR_INTERACTIVE_REQUIRED');
 const {profile,source}=scenarioTour(bundle);
 const result=await interactiveTour({profile,source,signal,onFailure:d=>console.warn(`Capture ${runId}: ${d.code}; step ${d.step}; phase ${d.phase}`)});
 const path=join(result.dir,'report.json');
 const verified=await verifyTour(path);
 if(!signal.aborted&&env.IVS_NARRATION_INPUT_ROOT&&env.IVS_NARRATION_VOICE_PROFILE){
  try{const input=await prepareNarrationInput({runId,root:env.IVS_NARRATION_INPUT_ROOT,reportPath:path,voiceProfilePath:env.IVS_NARRATION_VOICE_PROFILE,verified,signal});console.log(input.status==='prepared'?'Brouillon de faits créé : revue et enrichissement local requis.':'Entrée de narration existante conservée.');}catch{console.log('Préparation des faits indisponible : préparer les entrées manuellement.');}
 }
 if(signal.aborted)return false;
 console.log(`Production ${runId}: capture locale vérifiée, transfert à suivre. Rapport: ${path}`);
 return path;
}
