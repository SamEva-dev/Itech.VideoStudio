// CORE-004: opt-in, fail-closed still-frame capture; never use Playwright recordVideo here.
const fail = code => { throw new Error(code); };
const safeStages = new Set(['public','demo-content']);
const sensitiveSelectors = ['input:not([type=button]):not([type=submit]):not([type=reset])','textarea','select','[contenteditable]:not([contenteditable="false"])','[role="textbox"]','canvas','video','object','embed','input[type=password]','input[type=email]','input[type=tel]','input[autocomplete="one-time-code"]','input[autocomplete="current-password"]','input[autocomplete="new-password"]','[data-sensitive]','[data-private]'];
export function createPrivacyCapture({session, approve, sink, extraMasks=[], onBlocked=()=>{}}={}) {
  if (!session || typeof approve !== 'function' || typeof sink !== 'function' || !Array.isArray(extraMasks) || extraMasks.some(s=>typeof s!=='string'||!s.trim())) fail('PRIVACY_CONFIG_INVALID');
  const selectors=[...sensitiveSelectors,...extraMasks];
  let stage='blocked', epoch=0, busy=false, closed=false, frames=0;
  const setStage = next => { if(closed) fail('CAPTURE_CLOSED'); stage=safeStages.has(next)?next:'blocked'; epoch++; };
  return Object.freeze({
    setStage,
    suspend(){setStage('blocked');},
    close(){closed=true;stage='blocked';epoch++;},
    summary(){return {frames,publicationApproved:false,privacyReviewRequired:true};},
    async capture(){
      if(closed||busy||!safeStages.has(stage)) fail('CAPTURE_BLOCKED');
      busy=true; const version=epoch; let buffer, page, invalidate, onNavigation; let phase='check', invalidation=null;
      try {
        const tab=session.activeId(); page=session.page(tab); const url=page.url();
        const u=new URL(url); if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash) fail('CAPTURE_URL_UNSAFE');
        invalidate=()=>{invalidation??='CAPTURE_PAGE_CLOSED';epoch++;stage='blocked';};
        // Child documents are masked in their entirety. Their navigation alone
        // does not change the reviewed top-level page. Unknown events fail closed.
        onNavigation=frame=>{if(!frame||typeof page.mainFrame!=='function'||frame===page.mainFrame()){invalidation??='CAPTURE_MAIN_FRAME_NAVIGATED';epoch++;stage='blocked';}};
        page.on('framenavigated',onNavigation); page.on('close',invalidate);
        const check=()=>{if(invalidation)fail(invalidation);if(closed||version!==epoch)fail('CAPTURE_STATE_CHANGED');try{session.list();}catch{fail('CAPTURE_SESSION_INVALID');}if(session.activeId()!==tab)fail('CAPTURE_TAB_CHANGED');if(page.url()!==url)fail('CAPTURE_URL_CHANGED');};
        check();
        const approved=await approve('capture-reviewed-demo-frame');
        check();
        if(approved!==true)fail('CAPTURE_NOT_APPROVED');
        // Any iframe may contain private content; mask the whole frame by default.
        const mask=[...selectors,'iframe'].map(s=>page.locator(s));
        phase='screenshot'; buffer=await page.screenshot({type:'png',mask,maskColor:'#111827',timeout:10000,animations:'allow'});
        phase='check'; check();
        if(!Buffer.isBuffer(buffer)||!buffer.length)fail('CAPTURE_EMPTY');
        // Sink must be trusted, local and atomic. No raw image or URL in reports.
        phase='sink'; await sink(Buffer.from(buffer),{index:frames+1}); frames++;
        return {index:frames,privacyReviewRequired:true};
      } catch(e) { stage='blocked';epoch++; const safe=['CAPTURE_NOT_APPROVED','CAPTURE_INVALIDATED','CAPTURE_MAIN_FRAME_NAVIGATED','CAPTURE_PAGE_CLOSED','CAPTURE_STATE_CHANGED','CAPTURE_SESSION_INVALID','CAPTURE_TAB_CHANGED','CAPTURE_URL_CHANGED','CAPTURE_URL_UNSAFE','CAPTURE_PNG_INVALID','CAPTURE_EMPTY','SEGMENT_FRAME_LIMIT','SEGMENT_BINDING_MISMATCH','SEGMENT_TAB_COUNT_CHANGED','SEGMENT_INVALIDATED','SEGMENT_CANCELLED','NAVIGATION_BLOCKED','SESSION_CLOSED','TAB_NOT_FOUND']; try{onBlocked(safe.includes(e?.message)?e.message:invalidation??(phase==='screenshot'?'CAPTURE_SCREENSHOT_FAILED':'CAPTURE_BLOCKED'));}catch{} fail('CAPTURE_BLOCKED'); }
      finally { if(buffer)buffer.fill(0); if(page&&invalidate){page.off('framenavigated',onNavigation);page.off('close',invalidate);} busy=false; }
    }
  });
}
// Deliberate allowlist: do not copy exception messages, URLs, DOM, or arbitrary payloads.
export function privacyEvent(stage,status){
 const stages=['register','email','logout','login','session','capture','review','isolation'];
 const statuses=['passed','blocked','skipped','pending'];
 return {stage:stages.includes(stage)?stage:'unknown',status:statuses.includes(status)?status:'blocked'};
}
