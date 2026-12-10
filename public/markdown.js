function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(
      /\[([^\]]+)]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    )
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
}

function normalizeCommonLatex(value) {
  const temperaturePattern =
    "([+-]?\\d+(?:\\.\\d+)?)\\s*\\^\\s*(?:\\{\\\\circ\\}|\\\\circ)\\s*(?:\\\\(?:text|mathrm)\\s*\\{\\s*([CF])\\s*\\}|([CF]))";
  const temperature = new RegExp(temperaturePattern, "gi");
  const replaceTemperature = (_match, temperature, wrappedUnit, bareUnit) =>
    `${temperature}°${(wrappedUnit || bareUnit).toUpperCase()}`;
  const replaceExpression = (match, expression) => {
    const normalized = expression.replace(temperature, replaceTemperature);
    if (normalized !== expression) return normalized.trim();
    const looksLikeLatex =
      /\\[A-Za-z]+|\^|_|[=<>]|[{}]|\\(?:,|;|!| )/.test(expression) ||
      /^\s*[A-Za-z]\s*$/.test(expression);
    return looksLikeLatex ? `\\(${expression.trim()}\\)` : match;
  };

  return String(value)
    .split(/(`[^`\n]*`)/g)
    .map((segment) => {
      if (segment.startsWith("`") && segment.endsWith("`")) return segment;
      return segment
        .replace(/(?<!\$)\$([^$\n]+)\$(?!\$)/g, replaceExpression)
        .replace(/\\\(([^\n]+?)\\\)/g, replaceExpression);
    })
    .join("");
}

function tableCells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableDivider(line) {
  const cells = tableCells(line);
  return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function normalizeMarkdownEscapes(markdown) {
  const lines = String(markdown || "")
    .replaceAll("\r\n", "\n")
    .split("\n");
  let inCodeBlock = false;

  return lines
    .map((line) => {
      if (line.trim().startsWith("```")) {
        inCodeBlock = !inCodeBlock;
        return line;
      }
      if (inCodeBlock) return line;

      let normalized = normalizeCommonLatex(line)
        .replace(/^(\s*)\\(#{1,6})[ \u00a0]+/, "$1$2 ")
        .replace(/\\\*\\\*([^\n]+?)\\\*\\\*/g, "**$1**")
        .replace(/\\_\\_([^\n]+?)\\_\\_/g, "__$1__");

      if (/^\s*(?:\\[*_-]\s*){3,}$/.test(normalized)) {
        normalized = normalized.replaceAll("\\", "");
      }
      return normalized;
    })
    .join("\n");
}

export function renderMarkdown(markdown) {
  const lines = normalizeMarkdownEscapes(markdown).split("\n");
  const output = [];
  let paragraph = [];
  let list = null;
  let code = null;

  const closeParagraph = () => {
    if (paragraph.length)
      output.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (list) output.push(`</${list}>`);
    list = null;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = line.trim().match(/^```([A-Za-z0-9_+.-]*)\s*$/);
    if (fence) {
      closeParagraph();
      closeList();
      if (code === null) code = { language: fence[1], lines: [] };
      else {
        const language = code.language || "Code";
        const languageClass = code.language
          ? ` class="language-${escapeHtml(code.language)}"`
          : "";
        output.push(
          `<div class="code-block"><div class="code-toolbar"><span>${escapeHtml(language)}</span><button type="button" data-copy-code>Copy code</button></div><pre><code${languageClass}>${escapeHtml(code.lines.join("\n"))}</code></pre></div>`,
        );
        code = null;
      }
      continue;
    }
    if (code !== null) {
      code.lines.push(line);
      continue;
    }
    if (!line.trim()) {
      closeParagraph();
      closeList();
      continue;
    }
    if (
      line.includes("|") &&
      lines[index + 1]?.includes("|") &&
      isTableDivider(lines[index + 1])
    ) {
      closeParagraph();
      closeList();
      const headers = tableCells(line);
      const alignments = tableCells(lines[index + 1]).map((cell) =>
        cell.startsWith(":") && cell.endsWith(":")
          ? "center"
          : cell.endsWith(":")
            ? "right"
            : "left",
      );
      const rows = [];
      index += 2;
      while (
        index < lines.length &&
        lines[index].includes("|") &&
        lines[index].trim()
      ) {
        rows.push(tableCells(lines[index]));
        index += 1;
      }
      index -= 1;
      const headerHtml = headers
        .map(
          (cell, cellIndex) =>
            `<th style="text-align:${alignments[cellIndex] || "left"}">${inlineMarkdown(cell)}</th>`,
        )
        .join("");
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${headers.map((_, cellIndex) => `<td style="text-align:${alignments[cellIndex] || "left"}">${inlineMarkdown(row[cellIndex] || "")}</td>`).join("")}</tr>`,
        )
        .join("");
      output.push(
        `<div class="table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
      );
      continue;
    }
    const horizontalRule = line.match(
      /^\s*(?:\*\s*){3,}$|^\s*(?:-\s*){3,}$|^\s*(?:_\s*){3,}$/,
    );
    if (horizontalRule) {
      closeParagraph();
      closeList();
      output.push("<hr>");
      continue;
    }
    const heading = line.match(/^(#{1,6})[ \u00a0]+(.+)$/);
    if (heading) {
      closeParagraph();
      closeList();
      const level = Math.min(heading[1].length + 2, 6);
      output.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ordered || unordered) {
      closeParagraph();
      const nextList = ordered ? "ol" : "ul";
      if (list !== nextList) {
        closeList();
        list = nextList;
        output.push(`<${list}>`);
      }
      output.push(`<li>${inlineMarkdown((ordered || unordered)[1])}</li>`);
      continue;
    }
    const quote = line.match(/^>\s?(.+)$/);
    if (quote) {
      closeParagraph();
      closeList();
      output.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`);
      continue;
    }
    closeList();
    paragraph.push(line.trim());
  }
  closeParagraph();
  closeList();
  if (code !== null)
    output.push(`<pre><code>${escapeHtml(code.lines.join("\n"))}</code></pre>`);
  return output.join("");
}
