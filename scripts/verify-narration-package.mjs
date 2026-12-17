import {verifyNarrationPackage} from '../src/core/verify-narration-package.mjs';
try{if(process.argv.length!==3)throw Error('USAGE');console.log(JSON.stringify(await verifyNarrationPackage(process.argv[2]),null,2));}catch{console.error('NARRATION_PACKAGE_VERIFICATION_FAILED');process.exitCode=1;}
