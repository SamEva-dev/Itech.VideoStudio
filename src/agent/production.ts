import { renderProduction } from "./render-production.mjs";
import { uploadVerifiedNarration } from "./narration-upload.mjs";
import { uploadVerifiedCapture } from "./capture-upload.mjs";
import { createCapturePauseGate } from "./capture-pause.mjs";
import { createRecorderPreview } from "./recorder-preview.mjs";
import { createCaptureApproval } from "./capture-approval.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function pollProduction(
  target: URL,
  key: string,
  signal: AbortSignal,
  ready: (signal: AbortSignal) => boolean | Promise<boolean>,
  send: typeof fetch = fetch,
  renewEveryMs = 30000,
  capture?: (
    bundle: unknown,
    signal: AbortSignal,
    runId: string,
    onVerifiedScene?: (reportPath:string,sceneId:string)=>Promise<void>,
    remoteApprove?: (request:unknown)=>Promise<boolean|{approved:boolean;focusApproved:boolean}|{approved:true;command:string}>,
    preview?: (request:any)=>Promise<void>,
    pauseGate?: (onPaused?: (exchange:(update:any)=>Promise<any>)=>Promise<void>)=>Promise<void>,
  ) => Promise<boolean | string>,
  narration?: (
    bundle: unknown,
    signal: AbortSignal,
    runId: string,
  ) => Promise<boolean | string>,
  renderEnabled = false,
  functional = false,
  functionalNarration?: (args:{bundle:unknown;run:any;base:URL;key:string;signal:AbortSignal;send:typeof fetch})=>Promise<unknown>,
): Promise<number> {
  const base = new URL(target);
  base.pathname = base.pathname.replace(
    "/agent-heartbeat/",
    "/production-worker/",
  );
  const work = new AbortController();
  const active = AbortSignal.any([signal, work.signal]);
  const post = (path: string, body?: object, s: AbortSignal = active) =>
    send(new URL(base.pathname + path, base), {
      method: "POST",
      headers: { "X-Agent-Key": key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.any([
        s,
        AbortSignal.timeout(path.endsWith("/renew") ? 65000 : path.endsWith("/review-open") ? 60000 : 15000),
      ]),
    });
  // The server lease is 120 seconds. Use request start (not response arrival)
  // as the conservative lower bound and leave 15 seconds of safety margin.
  let lastLeaseStart = performance.now();
  const leaseBudgetMs = 105000;
  const response = await post(
    renderEnabled ? "/claim-render" : functionalNarration ? "/claim-functional-narration" : narration ? "/claim-narration" : functional ? "/claim-functional" : "/claim",
  );
  if (response.status !== 200) {
    await response.body?.cancel();
    return response.status;
  }
  const payload = await response.json();
  const run = payload?.run;
  if (
    !run ||
    typeof run.id !== "string" ||
    typeof run.leaseId !== "string" ||
    !uuid.test(run.id) ||
    !uuid.test(run.leaseId) ||
    run.stage !==
      (renderEnabled ? "render" : narration||functionalNarration ? "narration" : "preflight") ||
    run.state !== "running" || ((functional||functionalNarration) && run.functionalCapture !== true)
  )
    throw Error("Invalid production run");
  if (active.aborted) return 0;
  let lost = 0;
  const renewal = new AbortController();
  const loop = (async () => {
    try {
      const renewSignal=AbortSignal.any([active,renewal.signal]);
      const interval=Math.min(30000,Math.max(1,renewEveryMs));
      while (!renewSignal.aborted) {
        const deadline=lastLeaseStart+leaseBudgetMs;
        await delay(Math.min(interval,Math.max(0,deadline-performance.now())),undefined,{signal:renewSignal});
        let status=503,renewed=false;
        for(let attempt=0;attempt<3&&!renewSignal.aborted;attempt++){
          const remaining=Math.floor(deadline-performance.now());
          if(remaining<=0)break;
          const sentAt=performance.now();
          let wait=Math.min(1000,interval)*(attempt+1);
          try{
            const result=await post(`/${run.id}/renew`,{leaseId:run.leaseId},AbortSignal.any([renewSignal,AbortSignal.timeout(Math.min(40000,remaining))]));
            status=result.status;
            const requestedDelay=Number(result.headers.get("Retry-After"));
            await result.body?.cancel().catch(()=>{});
            if(status===204){lastLeaseStart=sentAt;renewed=true;break;}
            if(![408,429,500,502,503,504].includes(status)){lost=status;work.abort();return;}
            if(status===429&&Number.isFinite(requestedDelay)&&requestedDelay>0)wait=Math.max(wait,requestedDelay*1000);
          }catch{
            if(renewSignal.aborted)return;
            status=503;
          }
          // No retry may cross the original confirmed lease's safety boundary.
          if(attempt===2||performance.now()+wait>=deadline)break;
          await delay(wait,undefined,{signal:renewSignal});
        }
        if(!renewed&&!renewSignal.aborted){lost=status;work.abort();return;}
      }
    } catch {
      if (!renewal.signal.aborted && !signal.aborted) {
        lost = 503;
        work.abort();
      }
    }
  })();
  try {
    let value = false;
    let completion = renderEnabled
      ? "complete-render"
      : narration||functionalNarration
        ? "complete-narration"
        : "complete";
    let texts: unknown;
    let failureReason: string | undefined;
    if (renderEnabled) {
      try {
        let lastReport = 0;
        value = await renderProduction({
          bundle: payload.captureBundle,
          base,
          run,
          key,
          signal: active,
          send,
          progress: async (p: {
            language: string;
            completed: number;
            total: number;
          }) => {
            console.log(`Render ${p.language}: ${p.completed}/${p.total}`);
            if (Date.now() - lastReport < 5000 && p.completed !== p.total)
              return;
            lastReport = Date.now();
            const languages:string[]=payload.captureBundle?.version===5?payload.captureBundle.languages:["fr","en"];
            const completed = languages.indexOf(p.language)*p.total + p.completed;
            try {
              const result = await post(`/${run.id}/render-progress`, {
                leaseId: run.leaseId,
                completed,
                total: languages.length * p.total,
              });
              await result.body?.cancel();
              if ([401, 403, 409].includes(result.status)) {
                work.abort();
                throw Error("Render lease lost");
              }
            } catch (e) {
              if (active.aborted) throw e;
            }
          },
        });
      } catch {
        value = false;
      }
    } else if (functionalNarration) {
      try {
        texts=await functionalNarration({bundle:payload.captureBundle,run,base,key,signal:active,send});
        if(!Array.isArray(texts)||!texts.length)throw Error("Invalid functional narration");
        completion="complete-narration-upload";value=true;
      } catch { value=false; }
    } else if (narration) {
      try {
        const result = await narration(payload.captureBundle, active, run.id);
        if (typeof result === "string") {
          texts = await uploadVerifiedNarration({
            dir: result,
            bundle: payload.captureBundle,
            base,
            runId: run.id,
            leaseId: run.leaseId,
            key,
            signal: active,
            send,
          });
          completion = "complete-narration-upload";
          value = true;
        } else value = result;
      } catch {
        value = false;
      }
    } else value = await ready(active);
    if (
      !renderEnabled &&
      !narration &&
      !functionalNarration &&
      value === true &&
      capture &&
      !active.aborted
    ) {
      const start = await post(`/${run.id}/begin-capture`, {
        leaseId: run.leaseId,
        ready: true,
      });
      if (start.status === 422) {
        await start.body?.cancel();
        value = false;
      } else {
        if (start.status !== 200) {
          await start.body?.cancel();
          return start.status;
        }
        completion = "complete-capture";
        const bundle = (await start.json())?.captureBundle;
        try {
          const uploaded = new Map<string,string>();
          const checkpoint = functional ? async (reportPath:string,sceneId:string) => {
            if(bundle?.version!==2||!Array.isArray(bundle.scenes)||uploaded.has(sceneId))throw Error("CAPTURE_UPLOAD_SCOPE");
            const matches=bundle.scenes.filter((s:any)=>s.id===sceneId);
            if(matches.length!==1)throw Error("CAPTURE_UPLOAD_SCOPE");
            await uploadVerifiedCapture({reportPath,bundle:{...bundle,scenes:matches},base,runId:run.id,leaseId:run.leaseId,key,signal:active,send,uploaded});
            if(!uploaded.has(sceneId))throw Error("CAPTURE_UPLOAD_RESPONSE");
          } : undefined;
          const remoteApprove=functional&&bundle?.uiApprovals===true?createCaptureApproval({post,runId:run.id,leaseId:run.leaseId,signal:active}):undefined;
          const preview=functional&&bundle?.remoteReview===true?createRecorderPreview({post,runId:run.id,leaseId:run.leaseId,signal:active}):undefined;
          const pauseGate=functional&&bundle?.pauseGate===true?createCapturePauseGate({post,runId:run.id,leaseId:run.leaseId,signal:active}):undefined;
          const captured = await capture(bundle, active, run.id, checkpoint, remoteApprove, preview,pauseGate);
          if (typeof captured === "string") {
            await uploadVerifiedCapture({
              reportPath: captured,
              bundle,
              base,
              runId: run.id,
              leaseId: run.leaseId,
              key,
              signal: active,
              send,
              uploaded,
            });
            completion = "complete-upload";
            value = true;
          } else value = captured;
        } catch (e) {
          value = false;
          if(functional) {
            const code=e instanceof Error?e.message:'';
            failureReason=['FUNCTIONAL_TARGET_UNRESOLVED','FUNCTIONAL_NO_TARGET','FUNCTIONAL_TARGET_CHANGED','FUNCTIONAL_APP_CONTEXT','FUNCTIONAL_CONTEXT_DISABLED','FUNCTIONAL_DECLINED','FUNCTIONAL_INPUT_MISSING','FUNCTIONAL_DOM_LIMIT','FUNCTIONAL_AUTO_NAVIGATION_FAILED','FUNCTIONAL_NAVIGATION_BLOCKED','FUNCTIONAL_AUTH_PROFILE_INVALID','FUNCTIONAL_AUTH_SECRETS_MISSING','FUNCTIONAL_AUTH_STATE_UNEXPECTED','FUNCTIONAL_AUTH_TARGET_AMBIGUOUS','FUNCTIONAL_AUTH_REJECTED','FUNCTIONAL_AUTH_CHALLENGE_REQUIRED','FUNCTIONAL_AUTH_RESULT_UNVERIFIED','FUNCTIONAL_AUTH_REGISTRATION_RECONCILE','FUNCTIONAL_AUTH_SECRET_VISIBLE','FUNCTIONAL_AUTOMATION_DISABLED','FUNCTIONAL_AUTOMATION_POLICY','FUNCTIONAL_DEMO_INPUT_DISABLED','FUNCTIONAL_DEMO_INPUT_FAILED','FUNCTIONAL_DEMO_VALUE_MISMATCH','FUNCTIONAL_CAPTURE_UPLOAD_FAILED','FUNCTIONAL_LAYOUT_UNSTABLE','FUNCTIONAL_APPROVAL_FAILED','FUNCTIONAL_APPROVAL_TIMEOUT','FUNCTIONAL_CONSENT_POLICY','FUNCTIONAL_PAUSE_TIMEOUT','FUNCTIONAL_PAUSE_FAILED'].includes(code)?code.toLowerCase():'functional_capture_failed';
          }
        }
        if(functional && completion !== "complete-upload") value = false;
      }
    }
    renewal.abort();
    await loop;
    if (lost || active.aborted) return lost;
    if(performance.now()-lastLeaseStart>=leaseBudgetMs){work.abort();return 503;}
    const result = await post(
      `/${run.id}/${completion}`,
      completion === "complete-narration-upload"
        ? { leaseId: run.leaseId, texts }
        : { leaseId: run.leaseId, ready: value === true, ...(failureReason?{failureReason}:{}) },
    );
    await result.body?.cancel();
    return result.status;
  } finally {
    renewal.abort();
    await loop;
    work.abort();
  }
}
