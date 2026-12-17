import { readFileSync } from "node:fs";
export function loadConfig(path: string) {
  const c = JSON.parse(readFileSync(path, "utf8"));
  if (
    !/^[a-z0-9-]+$/.test(c.id ?? "") ||
    typeof c.name !== "string" ||
    !c.name.trim()
  )
    throw Error("Identité application invalide");
  const u = new URL(c.baseUrl);
  if (
    c.environment !== "staging" ||
    u.protocol !== "https:" ||
    !u.hostname.split(".").includes("staging") ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw Error("URL staging HTTPS obligatoire");
  if (
    !Array.isArray(c.languages) ||
    c.languages.length !== 2 ||
    !c.languages.includes("fr") ||
    !c.languages.includes("en")
  )
    throw Error("Langues FR/EN obligatoires");
  if (
    c.video?.width !== 1920 ||
    c.video?.height !== 1080 ||
    c.video?.fps !== 30
  )
    throw Error("Profil vidéo invalide");
  const o = new URL(c.ollama.baseUrl);
  if (
    o.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(o.hostname) ||
    o.username ||
    o.password ||
    o.search ||
    o.hash ||
    o.pathname !== "/"
  )
    throw Error("Ollama doit être local");
  if (typeof c.ollama.model !== "string" || !c.ollama.model.trim())
    throw Error("Modèle absent");
  return c;
}
