import { execFile } from "node:child_process";
export type Gpu = { name: string; memoryMiB: number };
export function parseNvidiaInventory(output: string): Gpu[] | null {
  const rows = output.trim().split(/\r?\n/);
  if (!output.trim() || rows.length > 8) return null;
  const result: Gpu[] = [];
  for (const row of rows) {
    const match = /^(.+),\s*(\d+)\s*$/.exec(row);
    if (!match) return null;
    const name = match[1].trim(),
      memoryMiB = Number(match[2]);
    if (
      !name ||
      name.length > 120 ||
      /[\x00-\x1f\x7f]/.test(name) ||
      !Number.isSafeInteger(memoryMiB) ||
      memoryMiB < 1 ||
      memoryMiB > 1048576
    )
      return null;
    result.push({ name, memoryMiB });
  }
  return result;
}
export async function discoverNvidia(): Promise<Gpu[] | null> {
  return new Promise((resolve) =>
    execFile(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { timeout: 5000, windowsHide: true, maxBuffer: 16384 },
      (error, stdout) => resolve(error ? null : parseNvidiaInventory(stdout)),
    ),
  );
}
