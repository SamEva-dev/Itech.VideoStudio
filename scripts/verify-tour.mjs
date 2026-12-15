import {verifyTour} from '../src/core/verify-tour.mjs';
try{if(process.argv.length!==3)throw Error('TOUR_VERIFY_ARGUMENT');const result=await verifyTour(process.argv[2]);console.log(JSON.stringify(result,null,2));}catch(e){console.error(/^TOUR_VERIFY_[A-Z_]+$/.test(e?.message??'')?e.message:'TOUR_VERIFY_FAILED');process.exitCode=1;}
