import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const stylesheet = await readFile(new URL("./public/desktop-palettes.css", import.meta.url), "utf8");
const rgb = hex => hex.slice(1).match(/../g).map(byte => Number.parseInt(byte, 16) / 255);
const mix = (weight, a, b) => a.map((channel, i) => channel * weight + b[i] * (1 - weight));
const luminance = channels => channels.map(channel => channel <= .04045
  ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4)
  .reduce((total, channel, i) => total + channel * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + .05) / (low + .05);
};

test("each desktop palette has distinct accents and readable core text and button pairs", () => {
  const blocks = [...stylesheet.matchAll(/html\[data-theme="([a-z-]+)"\]\s*\{([^}]+)\}/g)];
  assert.equal(blocks.length, 8);
  const allAccents = new Set();
  for (const [, name, body] of blocks) {
    const tokens = Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[a-f0-9]{6});/gi)]
      .map(([, key, value]) => [key, rgb(value)]));
    const { accent, companion, chrome, text, muted, paper, "primary-highlight": highlight, "reading-surface": reading } = tokens;
    assert.ok(accent && companion && highlight && paper && chrome && text && muted && reading, `${name} should define the whole palette`);
    assert.notDeepEqual(accent, companion, `${name} secondary hue`);
    allAccents.add(accent.join(","));
    const dark = rgb("#101c26");
    const white = rgb("#ffffff");
    const sidebarShade = mix(.10, accent, chrome);
    const selection = mix(.15, accent, paper);
    const titleInk = mix(.66, accent, dark);
    const controlInk = mix(.59, accent, text);
    const companionInk = mix(.32, companion, rgb("#1d1920"));
    const companionWash = mix(.21, companion, paper);
    const companionChip = mix(.35, companion, paper);
    for (const [pair, foreground, background] of [
      ["button low", white, accent], ["button highlight", white, highlight],
      ["body", text, paper], ["muted body", muted, reading],
      ["sidebar", text, sidebarShade], ["sidebar secondary", muted, sidebarShade],
      ["selection title", titleInk, selection], ["selection action", controlInk, selection],
      ["user bubble", text, companionWash], ["companion chip", companionInk, companionChip],
      ["companion title", companionInk, companionWash],
    ]) {
      const ratio = contrast(foreground, background);
      assert.ok(ratio >= 4.5, `${name} ${pair}: ${ratio.toFixed(2)}:1 below 4.5:1`);
    }
  }
  assert.equal(allAccents.size, blocks.length);
});
