const FIRECRAWL_SCRAPE_ENDPOINT = "https://api.firecrawl.dev/v2/scrape";

function safeWebUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function firecrawlMarkdown(payload) {
  return String(payload?.data?.markdown || "").trim();
}

export async function deepReadFirecrawl(sources, apiKey, options = {}) {
  if (!apiKey) throw new Error("Firecrawl is not configured yet");
  const fetcher = options.fetcher || fetch;
  const limit = Math.max(1, Number(options.limit) || sources.length);
  const maxChars = Math.max(
    500,
    Math.min(20_000, Number(options.maxChars) || 5000),
  );
  const selected = sources
    .map((source) => ({ ...source, url: safeWebUrl(source.url) }))
    .filter((source) => source.url)
    .slice(0, limit);
  const results = await Promise.allSettled(
    selected.map(async (source) => {
      const response = await fetcher(FIRECRAWL_SCRAPE_ENDPOINT, {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          url: source.url,
          formats: ["markdown"],
          onlyMainContent: true,
          removeBase64Images: true,
          blockAds: true,
        }),
        signal: AbortSignal.timeout(options.timeoutMs || 30_000),
      });
      if (!response.ok)
        throw new Error(`Firecrawl scrape returned ${response.status}`);
      const markdown = firecrawlMarkdown(await response.json());
      if (!markdown) throw new Error("Firecrawl returned no readable content");
      return {
        ...source,
        content: markdown.slice(0, maxChars),
        deepRead: true,
      };
    }),
  );
  return results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
}
