import { OllamaClient } from "./client.ts";
import { pathToFileURL } from "node:url";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const model = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
export function heartbeatTarget(
  origin: string,
  workspace: string,
  agent: string,
): URL {
  const url = new URL(origin);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    ) ||
    !uuid.test(workspace) ||
    !uuid.test(agent)
  )
    throw Error("Configuration agent invalide");
  return new URL(`/api/v1/agent-heartbeat/${workspace}/${agent}`, url);
}
export async function collectInventory(
  client: Pick<OllamaClient, "models">,
): Promise<string[] | null> {
  try {
    const names = await client.models();
    if (
      !Array.isArray(names) ||
      names.some((n) => typeof n !== "string" || !model.test(n))
    )
      return null;
    const unique = [...new Set(names)].sort();
    return unique.length <= 40 ? unique : null;
  } catch {
    return null;
  }
}
export async function reportInventory(
  env: NodeJS.ProcessEnv,
  send: typeof fetch = fetch,
  client?: Pick<OllamaClient, "models">,
) {
  const target = heartbeatTarget(
    env.IVS_API_ORIGIN ?? "",
    env.IVS_WORKSPACE_ID ?? "",
    env.IVS_AGENT_ID ?? "",
  );
  const key = env.IVS_AGENT_KEY ?? "";
  if (!/^[A-Fa-f0-9]{64}$/.test(key)) throw Error("Clé agent invalide");
  const models = await collectInventory(
    client ??
      new OllamaClient(env.IVS_OLLAMA_URL ?? "http://127.0.0.1:11434", 5000),
  );
  const response = await send(target, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Agent-Key": key },
    body: JSON.stringify({
      version: "0.2.0",
      tools: models === null ? [] : ["ollama"],
      ollamaModels: models,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 204) throw Error(`Heartbeat HTTP ${response.status}`);
  return models;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const names = await reportInventory(process.env);
    console.log(
      names === null
        ? "Inventaire indisponible signalé"
        : `Inventaire transmis : ${names.length} modèle(s)`,
    );
  } catch {
    console.error(
      "Échec du rapport agent : vérifier la configuration, le réseau et la clé.",
    );
    process.exitCode = 1;
  }
}
