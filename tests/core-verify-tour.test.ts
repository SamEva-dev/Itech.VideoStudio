import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verifyTour} from '../src/core/verify-tour.mjs';
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'ivs-verify-'));try{const folder=randomUUID(),name=`segment-${randomUUID()}.mp4`,clip=`${folder}/${name}`,path=join(root,clip);await mkdir(join(root,folder));await writeFile(path,'invalid-media');const report={version:1,status:'public-tour-captured',publicationApproved:false,humanFinalReviewRequired:true,source:{workspaceId:randomUUID(),projectId:randomUUID(),scenarioId:randomUUID(),revision:1},steps:[{stepId:randomUUID(),action:'navigate',clip,sha256:createHash('sha256').update('invalid-media').digest('hex'),frames:30,durationSeconds:1}]};const file=join(root,'report.json');const save=()=>writeFile(file,JSON.stringify(report));await save();await fn({root,path,file,report,save});}finally{await rm(root,{recursive:true,force:true});}}
test('rejects altered bytes before probing',()=>fixture(async({path,file})=>{await writeFile(path,'altered');await assert.rejects(verifyTour(file),/TOUR_VERIFY_HASH/);}));
test('rejects traversal and publication claims',()=>fixture(async({report,save,file})=>{report.steps[0].clip='../outside.mp4';await save();await assert.rejects(verifyTour(file),/TOUR_VERIFY_STEP/);report.publicationApproved=true;await save();await assert.rejects(verifyTour(file),/TOUR_VERIFY_REPORT/);}));
test('rejects symlinked segments', {skip:process.platform==='win32'},()=>fixture(async({root,path,file})=>{await rm(path);const other=join(root,'other.mp4');await writeFile(other,'invalid-media');await symlink(other,path);await assert.rejects(verifyTour(file),/TOUR_VERIFY_PATH/);}));
let ffmpeg=false;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'});ffmpeg=true;}catch{}
test('real FFmpeg H264 segment passes verification and nonvideo fails', {skip:!ffmpeg},()=>fixture(async({path,file,report,save})=>{await assert.rejects(verifyTour(file));execFileSync('ffmpeg',['-y','-v','error','-f','lavfi','-i','color=c=blue:s=1920x1080:r=30:d=1','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',path],{timeout:30000});report.steps[0].sha256=createHash('sha256').update(await readFile(path)).digest('hex');await save();const result=await verifyTour(file);assert.equal(result.steps[0].frames,30);assert.equal(result.publicationApproved,false);}));
