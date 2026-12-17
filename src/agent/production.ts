import { renderProduction } from "./render-production.mjs";
import { uploadVerifiedNarration } from "./narration-upload.mjs";
import { uploadVerifiedCapture } from "./capture-upload.mjs";
import { setTimeout as delay } from "node:timers/promises";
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
  ) => Promise<boolean | string>,
  narration?: (
    bundle: unknown,
    signal: AbortSignal,
    runId: string,
  ) => Promise<boolean | string>,
  renderEnabled = false,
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
        AbortSignal.timeout(path.endsWith("/renew") ? 65000 : 15000),
      ]),
    });
  const response = await post(
    renderEnabled ? "/claim-render" : narration ? "/claim-narration" : "/claim",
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
      (renderEnabled ? "render" : narration ? "narration" : "preflight") ||
    run.state !== "running"
  )
    throw Error("Invalid production run");
  if (active.aborted) return 0;
  let lost = 0;
  const renewal = new AbortController();
  const loop = (async () => {
    try {
      while (!renewal.signal.aborted && !active.aborted) {
        await delay(renewEveryMs, undefined, {
          signal: AbortSignal.any([active, renewal.signal]),
        });
        const result = await post(`/${run.id}/renew`, { leaseId: run.leaseId });
        await result.body?.cancel();
        if (result.status !== 204) {
          lost = result.status;
          work.abort();
          return;
        }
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
      : narration
        ? "complete-narration"
        : "complete";
    let texts: unknown;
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
            const completed = (p.language === "en" ? p.total : 0) + p.completed;
            try {
              const result = await post(`/${run.id}/render-progress`, {
                leaseId: run.leaseId,
                completed,
                total: 2 * p.total,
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
          const captured = await capture(bundle, active, run.id);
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
            });
            completion = "complete-upload";
            value = true;
          } else value = captured;
        } catch {
          value = false;
        }
      }
    }
    renewal.abort();
    await loop;
    if (lost || active.aborted) return lost;
    const result = await post(
      `/${run.id}/${completion}`,
      completion === "complete-narration-upload"
        ? { leaseId: run.leaseId, texts }
        : { leaseId: run.leaseId, ready: value === true },
    );
    await result.body?.cancel();
    return result.status;
  } finally {
    renewal.abort();
    await loop;
    work.abort();
  }
}
