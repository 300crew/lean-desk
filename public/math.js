import renderMathInElement from "/vendor/katex/contrib/auto-render.mjs";

const delimiters = [
  { left: "$$", right: "$$", display: true },
  { left: "\\[", right: "\\]", display: true },
  { left: "\\(", right: "\\)", display: false },
];

export function renderLatex(container) {
  if (!container) return;
  renderMathInElement(container, {
    delimiters,
    ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
    throwOnError: false,
    strict: "ignore",
    trust: false,
  });
}
