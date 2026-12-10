const SERPER_ENDPOINT = "https://google.serper.dev/search";

export function normalizeSerperResults(payload, limit = 5) {
  return (payload?.organic || []).slice(0, limit).flatMap((item) => {
    if (!item?.link || !item?.title) return [];
    try {
      const url = new URL(item.link);
      if (!['http:', 'https:'].includes(url.protocol)) return [];
      return [{
        title: String(item.title).slice(0, 240),
        url: url.toString(),
        snippet: String(item.snippet || "No summary supplied.").slice(0, 900),
      }];
    } catch {
      return [];
    }
  });
}

export async function searchSerper(query, apiKey, options = {}) {
  if (!apiKey) throw new Error("Serper is not configured yet");
  const fetcher = options.fetcher || fetch;
  const response = await fetcher(SERPER_ENDPOINT, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json", "X-API-KEY": apiKey },
    body: JSON.stringify({ q: query, num: options.limit || 5 }),
    signal: AbortSignal.timeout(options.timeoutMs || 10_000),
  });
  if (!response.ok) throw new Error(`Serper search returned ${response.status}`);
  return normalizeSerperResults(await response.json(), options.limit || 5);
}

export function webEvidencePrompt(query, sources, options = {}) {
  const compact = options.compact === true;
  const selectedSources = sources;
  const firstSourceChars = selectedSources.length > 1 ? 1000 : 2200;
  const remainingSourceChars = Math.max(
    180,
    Math.floor(
      (2200 - firstSourceChars) / Math.max(1, selectedSources.length - 1),
    ),
  );
  const evidence = selectedSources
    .map((source, index) => {
      const material = source.content || source.snippet;
      const compactChars = index === 0
        ? firstSourceChars
        : remainingSourceChars;
      const label = source.reader === "jina"
        ? "Reader excerpt"
        : source.deepRead
          ? "Page content"
          : "Snippet";
      return `[${index + 1}] ${source.title}\nURL: ${source.url}\n${label}: ${compact ? material.slice(0, compactChars) : material}`;
    })
    .join("\n\n");
  if (compact) {
    const answerShape = /\bweather\b/i.test(query)
      ? " Report Current temperature, Conditions, High, and Low. Keep a feels-like value separate from the actual temperature."
      : "";
    return `Use this current web evidence to answer the user's question directly. Do not repeat the evidence block. Give only the useful answer in one to four short sentences. If sources disagree, say so. Source links will be displayed separately by the app.${answerShape}\n\n${evidence}\n\nNow answer the user's question.`;
  }
  return `Web search query: ${query}\nRetrieved: ${new Date().toISOString()}\n\n${evidence}`;
}
