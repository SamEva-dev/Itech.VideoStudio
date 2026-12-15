import {scenarioTour} from '../core/scenario-tour.mjs';
import {interactiveTour} from '../core/interactive-tour.mjs';
import {verifyTour} from '../core/verify-tour.mjs';
import {join} from 'node:path';
export async function reviewedCapture(bundle,signal,runId){
 if(!process.stdin.isTTY||!process.stdout.isTTY||signal.aborted)throw Error('TOUR_INTERACTIVE_REQUIRED');
 const {profile,source}=scenarioTour(bundle);
 const result=await interactiveTour({profile,source,signal});
 const path=join(result.dir,'report.json');
 await verifyTour(path);
 if(signal.aborted)return false;
 console.log(`Production ${runId}: capture locale vérifiée, transfert à suivre. Rapport: ${path}`);
 return path;
}
