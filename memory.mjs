const STOP_WORDS = new Set(
  "a an and are as at be been but by for from had has have he her hers him his i if in into is it its me my of on or our ours she so than that the their theirs them they this to up us was we were what when where which who will with you your yours".split(
    " ",
  ),
);

export function estimateTokens(value) {
  const text = String(value || "");
  if (!text) return 0;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(Math.max(text.length / 3.4, words * 1.25)));
}

export function clipToTokens(value, maxTokens) {
  const text = String(value || "");
  if (estimateTokens(text) <= maxTokens) return text;
  return `${text.slice(0, Math.max(0, Math.floor(maxTokens * 3.2)))}\n[Content clipped to fit the selected model’s context.]`;
}

function terms(value) {
  return [
    ...new Set(
      String(value || "")
        .toLowerCase()
        .match(/[a-z0-9]{3,}/g) || [],
    ),
  ]
    .filter((term) => !STOP_WORDS.has(term))
    .slice(0, 36);
}

function passages(text, size = 1400) {
  const paragraphs = String(text || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  const output = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current && current.length + paragraph.length > size) {
      output.push(current);
      current = "";
    }
    if (paragraph.length > size) {
      for (let start = 0; start < paragraph.length; start += size)
        output.push(paragraph.slice(start, start + size));
    } else current += `${current ? "\n\n" : ""}${paragraph}`;
  }
  if (current) output.push(current);
  return output;
}

export function selectResourcePassages(resources, query, maxTokens) {
  const queryTerms = terms(query);
  const candidates = resources.flatMap((resource) =>
    passages(resource.content).map((content, index) => {
      const searchable = `${resource.title} ${content}`.toLowerCase();
      const score =
        queryTerms.reduce(
          (total, term) => total + (searchable.includes(term) ? 2 : 0),
          0,
        ) + (index === 0 ? 0.2 : 0);
      return {
        ...resource,
        content,
        score,
        index,
        tokens: estimateTokens(content),
      };
    }),
  );
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  const selected = [];
  let used = 0;
  for (const candidate of candidates) {
    if (selected.length && candidate.score <= 0) continue;
    if (used + candidate.tokens > maxTokens) continue;
    selected.push(candidate);
    used += candidate.tokens;
    if (used >= maxTokens * 0.9) break;
  }
  return { passages: selected, tokens: used, totalResources: resources.length };
}

export function resourceCitations(passages, maxExcerptChars = 420) {
  const seen = new Set();
  return (Array.isArray(passages) ? passages : []).flatMap((passage) => {
    const resourceId = String(passage?.id || "");
    const passageNumber = Math.max(1, Number(passage?.index) + 1 || 1);
    const key = `${passage?.type}:${resourceId}:${passageNumber}`;
    if (!resourceId || seen.has(key)) return [];
    seen.add(key);
    const normalized = String(passage?.content || "")
      .replace(/\s+/g, " ")
      .trim();
    const excerpt =
      normalized.length > maxExcerptChars
        ? `${normalized.slice(0, Math.max(0, maxExcerptChars - 1)).trimEnd()}…`
        : normalized;
    return [
      {
        kind: "local-resource",
        resourceId,
        resourceType: passage?.type === "note" ? "note" : "file",
        title: String(passage?.title || "Untitled local resource"),
        passage: passageNumber,
        excerpt,
      },
    ];
  });
}

function meaningfulSentences(text) {
  const cleaned = String(text || "")
    .replace(/```[\s\S]*?```/g, "[code discussed]")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = cleaned.match(/[^.!?]+[.!?]?/g) || [];
  const priority =
    /\b(decid|prefer|must|need|want|should|constraint|important|remember|do not|don't|next|question|goal)\b/i;
  return sentences
    .map((sentence, index) => ({
      sentence: sentence.trim(),
      score: (priority.test(sentence) ? 3 : 0) + (index === 0 ? 1 : 0),
    }))
    .filter((item) => item.sentence);
}

export function compressHistory(messages, maxTokens) {
  const rawTokens = messages.reduce(
    (total, message) => total + estimateTokens(message.content),
    0,
  );
  if (rawTokens <= maxTokens)
    return {
      messages,
      summary: "",
      compressedIds: [],
      rawTokens,
      usedTokens: rawTokens,
    };
  const recent = [];
  let recentTokens = 0;
  const recentBudget = Math.floor(maxTokens * 0.68);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const tokens = estimateTokens(message.content);
    if (!recent.length && tokens > recentBudget) {
      const clipped = {
        ...message,
        content: clipToTokens(message.content, recentBudget),
      };
      recent.unshift(clipped);
      recentTokens += estimateTokens(clipped.content);
      break;
    }
    if (recent.length && recentTokens + tokens > recentBudget) break;
    recent.unshift(message);
    recentTokens += tokens;
  }
  const recentIds = new Set(recent.map((message) => message.id));
  const older = messages.filter((message) => !recentIds.has(message.id));
  const candidates = older.flatMap((message) =>
    meaningfulSentences(message.content).map((item) => ({
      ...item,
      id: message.id,
      role: message.role,
    })),
  );
  candidates.sort((a, b) => b.score - a.score);
  const lines = [];
  const seen = new Set();
  const summaryBudget = Math.max(0, maxTokens - recentTokens);
  let summaryTokens = 0;
  for (const candidate of candidates) {
    const key = candidate.sentence.toLowerCase();
    if (seen.has(key)) continue;
    const line = `- ${candidate.role}: ${candidate.sentence} [source:${candidate.id}]`;
    const lineTokens = estimateTokens(line);
    if (summaryTokens + lineTokens > summaryBudget) continue;
    seen.add(key);
    lines.push(line);
    summaryTokens += lineTokens;
  }
  const summary = lines.length
    ? `Compressed earlier conversation:\n${lines.join("\n")}`
    : "Earlier conversation was omitted to fit the model context.";
  return {
    messages: recent,
    summary,
    compressedIds: older.map((message) => message.id),
    rawTokens,
    usedTokens: recentTokens + estimateTokens(summary),
  };
}

export function buildContextPlan({
  history,
  currentMessage,
  resources = [],
  contextWindow = 32768,
  systemTokens = 700,
}) {
  const outputReserve = Math.max(
    1024,
    Math.min(8192, Math.floor(contextWindow * 0.2)),
  );
  const inputBudget = Math.max(
    2048,
    contextWindow - outputReserve - systemTokens,
  );
  const current = clipToTokens(currentMessage, Math.floor(inputBudget * 0.42));
  const currentTokens = estimateTokens(current);
  const resourceBudget = Math.max(
    0,
    Math.floor(Math.min(inputBudget * 0.28, inputBudget - currentTokens)),
  );
  const selectedResources = selectResourcePassages(
    resources,
    currentMessage,
    resourceBudget,
  );
  const historyBudget = Math.max(
    512,
    inputBudget - currentTokens - selectedResources.tokens,
  );
  const compacted = compressHistory(history, historyBudget);
  const usedTokens =
    systemTokens +
    currentTokens +
    selectedResources.tokens +
    compacted.usedTokens;
  return {
    contextWindow,
    outputReserve,
    inputBudget,
    usedTokens,
    percent: Math.min(
      100,
      Math.round(
        (usedTokens / Math.max(1, contextWindow - outputReserve)) * 100,
      ),
    ),
    state:
      usedTokens > (contextWindow - outputReserve) * 0.88
        ? "red"
        : compacted.compressedIds.length
          ? "yellow"
          : "green",
    currentMessage: current,
    history: compacted.messages,
    summary: compacted.summary,
    compressedMessageIds: compacted.compressedIds,
    resources: selectedResources.passages,
    resourceCount: selectedResources.totalResources,
    selectedPassageCount: selectedResources.passages.length,
    approximate: true,
  };
}
