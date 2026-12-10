const JINA_READER_ENDPOINT = "https://r.jina.ai/";

function safeWebUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function queryTerms(query) {
  const ignored = new Set([
    "and",
    "are",
    "for",
    "from",
    "how",
    "the",
    "this",
    "what",
    "with",
  ]);
  return [
    ...new Set(
      String(query || "")
        .toLowerCase()
        .match(/[a-z0-9][a-z0-9'-]{2,}/g) || [],
    ),
  ].filter((term) => !ignored.has(term));
}

export function relevantReaderExcerpt(content, query, maxChars = 1600) {
  const limit = Math.max(500, Math.min(5000, Number(maxChars) || 1600));
  const blocks = String(content || "")
    .split(/\n\s*\n/)
    .map((text, index) => ({ index, text: text.trim() }))
    .filter(({ text }) => text);
  const terms = queryTerms(query);
  const ranked = blocks
    .map((block) => ({
      ...block,
      score:
        (block.index < 3 ? 2 : 0) +
        terms.reduce(
          (score, term) =>
            score + (block.text.toLowerCase().includes(term) ? 2 : 0),
          0,
        ),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index);
  const selected = [];
  let length = 0;
  for (const block of ranked) {
    if (length && length + block.text.length + 2 > limit) continue;
    selected.push(block);
    length += block.text.length + 2;
    if (length >= limit) break;
  }
  return selected
    .sort((left, right) => left.index - right.index)
    .map(({ text }) => text)
    .join("\n\n")
    .slice(0, limit);
}

async function requestJina(url, apiKey, fetcher, timeoutMs) {
  const headers = { accept: "text/plain" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  return fetcher(`${JINA_READER_ENDPOINT}${url}`, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function readJina(sources, apiKey = "", options = {}) {
  const fetcher = options.fetcher || fetch;
  const limit = Math.max(1, Number(options.limit) || sources.length);
  const maxChars = Math.max(
    500,
    Math.min(10_000, Number(options.maxChars) || 1600),
  );
  const selected = sources
    .map((source) => ({ ...source, url: safeWebUrl(source.url) }))
    .filter((source) => source.url)
    .slice(0, limit);
  const results = await Promise.allSettled(
    selected.map(async (source) => {
      let response = await requestJina(
        source.url,
        apiKey,
        fetcher,
        options.timeoutMs || 30_000,
      );
      if (apiKey && options.anonymousFallback !== false && [401, 402, 403].includes(response.status))
        response = await requestJina(
          source.url,
          "",
          fetcher,
          options.timeoutMs || 30_000,
        );
      if (!response.ok)
        throw new Error(`Jina Reader returned ${response.status}`);
      const text = await response.text();
      if (!text.trim()) throw new Error("Jina Reader returned no readable content");
      return {
        ...source,
        content: options.compact
          ? relevantReaderExcerpt(text, options.query, maxChars)
          : text.slice(0, maxChars),
        reader: "jina",
        deepRead: !options.compact,
      };
    }),
  );
  return results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
}
