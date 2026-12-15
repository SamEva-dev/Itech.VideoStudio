// Explicit offline bridge for the historical VID-013 dry-run only.
import {readFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {generateScenes} from '../audio/scenes.mjs';
import {cutVideo} from '../video/cut.mjs';
import {montage} from '../video/montage.mjs';
import {finalize} from '../video/finalize.mjs';
import {polish} from '../video/polish.mjs';
import {brandIntro} from '../branding/intro.mjs';
import {brandOutro} from '../branding/outro.mjs';
import {brandChapters} from '../branding/chapters.mjs';
const load=async p=>JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));
export async function renderHistoricalDemo({preview,timelinePath,narrationPath,voiceProfile='config/voices/pedagora.json',brandProfile='config/branding/pedagora.json',root='output/core/historical-renders',approve}={}){
 if(typeof approve!=='function'||await approve('reviewed-historical-inputs')!==true)throw Error('HISTORICAL_INPUTS_NOT_APPROVED');
 const narration=await load(narrationPath),timeline=await load(timelinePath),profile=await load(voiceProfile);
 if(narration.id!=='VID-013'||narration.mode!=='dry-run'||narration.publicationApproved!==false||timeline.publicationApproved!==false)throw Error('HISTORICAL_DEMO_ONLY');
 const dir=resolve(root,randomUUID());await mkdir(dir,{recursive:true});
 const audio=await generateScenes({narration,timeline,profile,root:join(dir,'audio')});
 const cuts=await cutVideo(preview,timelinePath,join(dir,'cuts'));
 const mounted=await montage(cuts,audio,join(dir,'montage'));
 const finalized=await finalize(mounted,audio,join(dir,'finalized'));
 const polished=await polish(finalized,mounted,join(dir,'polished'));
 const intro=await brandIntro(polished,mounted,join(dir,'intro'),brandProfile);
 const outro=await brandOutro(intro,mounted,join(dir,'outro'),brandProfile);
 const chapters=await brandChapters(outro,mounted,join(dir,'chapters'),brandProfile);
 return {dir,chapters,publicationApproved:false};
}
