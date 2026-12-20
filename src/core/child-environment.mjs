// Keep agent-only values out of renderer, browser and diagnostic child environments.
export const isAgentSecretKey = key => /^(?:IVS_AGENT_KEY|IVS_DEMO_SECRET_.*)$/i.test(key);
export function withoutAgentSecrets(env = process.env) {
 return Object.fromEntries(Object.entries(env).filter(([key]) => !isAgentSecretKey(key)));
}
// Called only at the worker entrypoint: the agent retains its private snapshot.
export function takeAgentEnvironment(env = process.env) {
 const snapshot = {...env};
 for (const key of Object.keys(env)) if (isAgentSecretKey(key)) delete env[key];
 return snapshot;
}
