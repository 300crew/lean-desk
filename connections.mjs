export const connectionKeys = Object.freeze({
  LM_STUDIO_API_KEY: "LM Studio token (optional)",
  OLLAMA_API_KEY: "Ollama token (optional)",
  LMSTUDIO_ACCESS_CLIENT_ID: "Cloudflare Access client ID (optional)",
  LMSTUDIO_ACCESS_CLIENT_SECRET: "Cloudflare Access client secret (optional)",
  OPENAI_API_KEY: "OpenAI", GEMINI_API_KEY: "Gemini", XAI_API_KEY: "Grok (xAI)",
  CLAUDE_API_KEY: "Claude", DEEPSEEK_API_KEY: "DeepSeek", PERPLEXITY_API_KEY: "Perplexity",
  SERPER_API_KEY: "Serper", FIRECRAWL_API_KEY: "Firecrawl", JINA_API_KEY: "Jina Reader",
});

let lookup = () => undefined;

export function useConnectionLookup(callback) {
  lookup = callback;
}

export function connectionKey(name) {
  return lookup(name)?.value || process.env[name] || "";
}

export function normalizeKeyChanges(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Supply an object of connection keys");
  return Object.entries(value).map(([name, key]) => {
    if (!Object.hasOwn(connectionKeys, name)) throw new Error("Unknown connection key");
    if (key === null) return [name, null];
    if (typeof key !== "string" || !key.trim() || key.length > 4096 || /[\u0000-\u001f\u007f]/.test(key))
      throw new Error("Enter a valid single-line connection key");
    return [name, key.trim()];
  });
}
