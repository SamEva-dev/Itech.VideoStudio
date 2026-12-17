import {readFile} from 'node:fs/promises';
import {validatePublicTour} from '../src/core/public-tour.mjs';
import {scenarioTour} from '../src/core/scenario-tour.mjs';
import {interactiveTour} from '../src/core/interactive-tour.mjs';
const controller=new AbortController();const stop=()=>controller.abort();process.on('SIGINT',stop);
try{
 if(!process.stdin.isTTY||!process.stdout.isTTY||!(process.argv.length===3||(process.argv.length===4&&process.argv[2]==='--scenario')))throw Error('TOUR_INTERACTIVE_REQUIRED');
 const fromScenario=process.argv[2]==='--scenario';
 const raw=JSON.parse((await readFile(process.argv[fromScenario?3:2],'utf8')).replace(/^\uFEFF/,''));
 const {profile,source}=fromScenario?scenarioTour(raw):{profile:validatePublicTour(raw),source:undefined};
 const result=await interactiveTour({profile,source,signal:controller.signal,onFailure:d=>console.error(`Capture : ${d.code}; étape ${d.step}; phase ${d.phase}`)});console.log(JSON.stringify(result,null,2));
}catch(e){console.error(/^TOUR_[A-Z_]+$|^SEGMENT_[A-Z_]+$|^CAPTURE_[A-Z_]+$/.test(e?.message??'')?e.message:'TOUR_FAILED');process.exitCode=1;}finally{process.off('SIGINT',stop);}
