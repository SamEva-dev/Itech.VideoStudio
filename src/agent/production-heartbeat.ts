import { setTimeout as delay } from "node:timers/promises";
// Keep the heartbeat separate from the task lease. The task itself remains strictly serial.
export async function withProductionHeartbeat(
  task: (signal: AbortSignal) => Promise<number>,
  beat: (signal: AbortSignal) => Promise<number>,
  external: AbortSignal,
  intervalMs = 30000,
): Promise<number> {
  const controller = new AbortController(),
    signal = AbortSignal.any([external, controller.signal]);
  let revoked = 0;
  const loop = (async () => {
    while (!signal.aborted) {
      try {
        await delay(intervalMs, undefined, { signal });
        if (signal.aborted) break;
        const status = await beat(signal);
        if ([401, 403].includes(status)) {
          revoked = status;
          controller.abort();
          break;
        }
      } catch {
        if (signal.aborted)
          break; /* transient failures do not override the production lease */
      }
    }
  })();
  try {
    const result = await task(signal);
    return revoked || result;
  } catch (e) {
    if (revoked) return revoked;
    throw e;
  } finally {
    controller.abort();
    await loop;
  }
}
