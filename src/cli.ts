import { OllamaClient } from "./ollama/client.ts";
import { generate, validateBrief } from "./ollama/scenario.ts";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadConfig } from "./config.ts";
const command = process.argv[2];
const config = process.argv[3] ?? "config/pedagora.json";
try {
  const c = loadConfig(config);
  if (command === "config:check")
    console.log(
      `OK : ${c.name} / ${c.environment} / ${c.languages.join(", ")}`,
    );
  else if (command === "ai:models") {
    console.log((await new OllamaClient(c.ollama.baseUrl).models()).join("\n"));
  } else if (command === "ai:generate") {
    const path = process.argv[4] ?? "sources/briefs/VID-013.json";
    const model = process.argv[5] ?? c.ollama.model;
    const brief = JSON.parse(readFileSync(path, "utf8"));
    validateBrief(brief);
    const result = await generate(
      new OllamaClient(c.ollama.baseUrl),
      model,
      brief,
    );
    const dir = `output/${c.id}/drafts`;
    mkdirSync(dir, { recursive: true });
    const target = `${dir}/${brief.id}-${Date.now()}.json`;
    writeFileSync(target, JSON.stringify(result, null, 2) + "\n", {
      flag: "wx",
    });
    console.log(`Brouillon généré : ${target}`);
  } else if (command === "doctor") {
    let failures = 0;
    function report(name: string, ok: boolean, detail: string) {
      console.log(`${ok ? "OK" : "MANQUANT"} | ${name} | ${detail}`);
      if (!ok) failures++;
    }
    const [major, minor] = process.versions.node.split(".").map(Number);
    report(
      "Node.js",
      major > 22 || (major === 22 && minor >= 16),
      process.version,
    );
    for (const [name, args] of [
      ["ffmpeg", ["-version"]],
      ["ffprobe", ["-version"]],
    ] as const) {
      const r = spawnSync(name, [...args], {
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
      });
      report(
        name,
        r.status === 0,
        r.status === 0
          ? (r.stdout.split("\n")[0] ?? "")
          : "Installer FFmpeg et vérifier PATH",
      );
    }
    try {
      const r = await fetch(new URL("/api/tags", c.ollama.baseUrl), {
        signal: AbortSignal.timeout(4000),
        redirect: "error",
      });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      const data = await r.json();
      report("Ollama API", true, "accessible");
      const found =
        Array.isArray(data.models) &&
        data.models.some(
          (m: { name?: string; model?: string }) =>
            m.name === c.ollama.model || m.model === c.ollama.model,
        );
      report(
        "Modèle Ollama",
        found,
        found ? c.ollama.model : `ollama pull ${c.ollama.model}`,
      );
    } catch {
      report("Ollama API", false, "Démarrer Ollama et vérifier son port");
    }
    console.log("Playwright / Kokoro : prévus dans les prochains sprints.");
    process.exitCode = failures ? 1 : 0;
  } else {
    throw Error(
      "Commande attendue : doctor, config:check, ai:models ou ai:generate",
    );
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
