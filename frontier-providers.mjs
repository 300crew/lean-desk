import { connectionKey } from "./connections.mjs";

const definitions = {
  openai: { label: "OpenAI", key: "OPENAI_API_KEY", baseUrl: "https://api.openai.com/v1" },
  claude: { label: "Claude", key: "CLAUDE_API_KEY", baseUrl: "https://api.anthropic.com/v1" },
  gemini: { label: "Gemini", key: "GEMINI_API_KEY", baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  perplexity: { label: "Perplexity", key: "PERPLEXITY_API_KEY", baseUrl: "https://api.perplexity.ai/v1" },
  deepseek: { label: "DeepSeek", key: "DEEPSEEK_API_KEY", baseUrl: "https://api.deepseek.com" },
  grok: { label: "Grok (xAI)", key: "XAI_API_KEY", baseUrl: "https://api.x.ai/v1" },
};

export function categorizeFrontierModel(provider, raw) {
  const id = String(raw.id || raw.name || "").replace(/^models\//, "");
  const identity = `${id} ${raw.displayName || ""}`.toLowerCase();
  const haystack = `${identity} ${raw.description || ""}`.toLowerCase();
  if (!id || /(embed|moderation|tts|speech|audio|transcri|realtime|image|imagen|veo|video|whisper|dall-e|babbage|davinci|computer-use)/.test(identity)) return null;
  if (provider === "gemini" && Array.isArray(raw.supportedGenerationMethods) && !raw.supportedGenerationMethods.includes("generateContent")) return null;
  let role = "balanced";
  if (provider === "perplexity" || /(sonar|search|research)/.test(haystack)) role = "research";
  else if (/(code|coder|codex)/.test(haystack)) role = "coding";
  else if (/(reason|thinking|pro|opus|ultra|deep)/.test(haystack)) role = "reasoning";
  else if (/(mini|nano|flash|haiku|lite|small|fast)/.test(haystack)) role = "fast";
  const nicknames = { fast: "Swift", balanced: "Horizon", reasoning: "Summit", coding: "Forge Cloud", research: "Scout" };
  return { provider, providerLabel: definitions[provider].label, id, displayName: raw.displayName || id, role, nickname: nicknames[role], external: true, contextWindow: raw.inputTokenLimit || raw.context_length || null, description: raw.description || "", owner: raw.owned_by || provider };
}

function status(id, error = null) {
  const item = definitions[id];
  const configured = Boolean(connectionKey(item.key));
  return { id, label: item.label, configured, online: configured && !error, error: error?.message || null };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Provider returned ${response.status}`);
  return response.json();
}

async function listOne(provider) {
  const definition = definitions[provider];
  const apiKey = connectionKey(definition.key);
  if (!apiKey) return { status: status(provider), models: [] };
  try {
    const headers = provider === "gemini"
      ? { "x-goog-api-key": apiKey }
      : provider === "claude"
        ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
        : { authorization: `Bearer ${apiKey}` };
    const result = await fetchJson(`${definition.baseUrl}/models`, { headers });
    const models = (result.data || result.models || []).map((raw) => categorizeFrontierModel(provider, raw)).filter(Boolean);
    return { status: status(provider), models };
  } catch (error) {
    return { status: status(provider, error), models: [] };
  }
}

export async function listFrontierModels() {
  const entries = await Promise.all(Object.keys(definitions).map(listOne));
  return { providers: entries.map(({ status: providerStatus }) => providerStatus), models: entries.flatMap(({ models }) => models).sort((a, b) => a.provider.localeCompare(b.provider) || a.role.localeCompare(b.role) || a.id.localeCompare(b.id)) };
}

function responseText(result) {
  if (typeof result.output_text === "string") return result.output_text;
  if (result.choices?.[0]?.message?.content) return result.choices[0].message.content;
  const gemini = result.candidates?.[0]?.content?.parts;
  if (gemini) return gemini.map((part) => part.text || "").join("");
  if (Array.isArray(result.content))
    return result.content.map((part) => part.text || "").join("");
  for (const item of result.output || []) {
    const text = (item.content || []).map((part) => part.text || "").join("");
    if (text) return text;
  }
  return "";
}

export function normalizeFrontierAnswer(answer) {
  const text = String(answer || "").trim();
  const wrappedMarkdown = text.match(/^```(?:markdown|md)\s*\n([\s\S]*?)\n```$/i);
  return wrappedMarkdown ? wrappedMarkdown[1].trim() : text;
}

export const frontierSystemInstructions = "You are a helpful assistant. Preserve all bracketed privacy placeholders exactly; never infer hidden values. Use Markdown when useful. Return ordinary Markdown directly so headings, lists, and tables render as styled content. Use plain Unicode symbols such as °F and °C instead of LaTeX unless mathematical notation is useful. Delimit inline LaTeX with \\( and \\), and display LaTeX with \\[ and \\]. Do not wrap an entire answer in a Markdown code fence. Use fenced code blocks only for actual source code or literal text the user needs preserved.";

export async function invokeFrontier({ provider, model, text, system = frontierSystemInstructions }) {
  const definition = definitions[provider];
  if (!definition) throw new Error("Unknown external provider");
  const apiKey = connectionKey(definition.key);
  if (!apiKey) throw new Error(`${definition.label} is not configured`);
  let url;
  const headers = { "content-type": "application/json" };
  let body;
  if (provider === "gemini") {
    url = `${definition.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    headers["x-goog-api-key"] = apiKey;
    body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text }] }] };
  } else if (provider === "claude") {
    url = `${definition.baseUrl}/messages`;
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    body = { model, system, max_tokens: 4096, messages: [{ role: "user", content: text }] };
  } else if (provider === "openai" || provider === "grok") {
    url = `${definition.baseUrl}/responses`;
    headers.authorization = `Bearer ${apiKey}`;
    body = { model, instructions: system, input: text, store: false };
  } else if (provider === "perplexity") {
    url = `${definition.baseUrl}/agent`;
    headers.authorization = `Bearer ${apiKey}`;
    body = { model, instructions: system, input: text };
  } else {
    url = `${definition.baseUrl}/chat/completions`;
    headers.authorization = `Bearer ${apiKey}`;
    body = { model, messages: [{ role: "system", content: system }, { role: "user", content: text }], temperature: 0.3 };
  }
  const result = await fetchJson(url, { method: "POST", headers, body: JSON.stringify(body) });
  const answer = normalizeFrontierAnswer(responseText(result));
  if (!answer) throw new Error(`${definition.label} returned no text`);
  return { answer, providerLabel: definition.label, usage: result.usage || result.usageMetadata || null };
}

export const frontierProviders = Object.freeze(Object.keys(definitions));
export const frontierProviderConfigured = (provider) =>
  Boolean(definitions[provider] && connectionKey(definitions[provider].key));
