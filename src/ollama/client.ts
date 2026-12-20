export class OllamaClient {
  readonly base: URL;
  readonly timeout: number;
  constructor(baseUrl: string, timeout = 180000) {
    this.base = new URL(baseUrl);
    this.timeout = timeout;
    if (
      this.base.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname) ||
      this.base.username ||
      this.base.password ||
      this.base.pathname !== "/" ||
      this.base.search ||
      this.base.hash
    )
      throw Error("Ollama doit être local");
  }
  async request(path: string, body?: object, signal?: AbortSignal) {
    if (!["/api/tags", "/api/chat"].includes(path))
      throw Error("Endpoint interdit");
    const r = await fetch(new URL(path, this.base), {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeout)]) : AbortSignal.timeout(this.timeout),
    });
    if (!r.ok) throw Error(`Ollama HTTP ${r.status}`);
    return await r.json();
  }
  async models(signal?: AbortSignal): Promise<string[]> {
    const d = await this.request("/api/tags", undefined, signal);
    if (!Array.isArray(d.models)) throw Error("Réponse modèles invalide");
    return [
      ...new Set<string>(
        d.models
          .map((m: { name?: string; model?: string }) => m.name ?? m.model)
          .filter((n: unknown) => typeof n === "string" && n.length > 0),
      ),
    ];
  }
  async chat(model: string, system: string, input: object, schema: object, signal?: AbortSignal) {
    const d = await this.request("/api/chat", {
      model,
      stream: false,
      think: false,
      format: schema,
      options: { temperature: 0.1, num_predict: 4096 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: JSON.stringify(input) },
      ],
    }, signal);
    if (
      d.done !== true ||
      d.done_reason === "length" ||
      typeof d.message?.content !== "string"
    )
      throw Error("Réponse Ollama incomplète");
    try {
      return JSON.parse(d.message.content);
    } catch {
      throw Object.assign(Error("Réponse JSON Ollama invalide"), { code: "ollama_invalid_json" });
    }
  }
}
