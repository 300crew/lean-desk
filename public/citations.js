export function normalizeCitationTitle(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function titlesMatch(left, right) {
  const a = normalizeCitationTitle(left);
  const b = normalizeCitationTitle(right);
  if (!a || !b) return false;
  return (
    a === b ||
    (Math.min(a.length, b.length) >= 6 &&
      (a.includes(b) || b.includes(a)))
  );
}

export function splitLocalCitationText(value, localSources) {
  const text = String(value || "");
  const sources = Array.isArray(localSources) ? localSources : [];
  const pattern =
    /[\[【]\s*(?:(Note|File|Source)\s*[:：]\s*)?(.{1,160}?)\s*(?:;|,|·|—|–|-)\s*(?:passage|p\.?)(?:\s*#)?\s*(\d+)\s*[\]】]/giu;
  const segments = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor)
      segments.push({ type: "text", value: text.slice(cursor, match.index) });
    const declaredType = match[1]?.toLowerCase();
    const passage = Number(match[3]);
    const eligibleSources = sources
      .map((source, index) => ({ source, index }))
      .filter(
        ({ source }) =>
          (!declaredType ||
            declaredType === "source" ||
            source.resourceType === declaredType),
      );
    const titleMatches = eligibleSources.filter(({ source }) =>
      titlesMatch(source.title, match[2]),
    );
    const exactMatches = titleMatches.filter(
      ({ source }) => Number(source.passage) === passage,
    );
    const resolved =
      exactMatches.length === 1
        ? exactMatches[0]
        : titleMatches.length === 1
          ? titleMatches[0]
          : null;
    if (resolved)
      segments.push({
        type: "citation",
        source: resolved.source,
        sourceIndex: resolved.index,
      });
    else segments.push({ type: "text", value: match[0] });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length)
    segments.push({ type: "text", value: text.slice(cursor) });
  return segments.length ? segments : [{ type: "text", value: text }];
}
