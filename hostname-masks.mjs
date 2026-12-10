import { isIP } from "node:net";

export function normalizeHostnameRules(input = []) {
  if (!Array.isArray(input) || input.length > 200) throw new Error("Use up to 200 hostname rules");
  const rules = new Map();
  for (const entry of input) {
    const hostname = String(entry?.hostname || "").trim().toLowerCase().replace(/\.$/, "");
    if (hostname.length > 253 || isIP(hostname) ||
        !hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
      throw new Error("Enter an ASCII hostname without a scheme, port, path, or wildcard");
    rules.set(hostname, { hostname, includeSubdomains: entry.includeSubdomains === true });
  }
  return [...rules.values()];
}

export function* hostnameMatches(text, rules = []) {
  for (const { hostname, includeSubdomains } of rules) {
    const literal = hostname.replaceAll(".", "\\.");
    const prefix = includeSubdomains ? "(?:[a-z0-9-]+\\.)*" : "";
    const pattern = new RegExp(`(?<![a-z0-9_.-])${prefix}${literal}(?![a-z0-9_-]|\\.[a-z0-9-])`, "gi");
    yield* text.matchAll(pattern);
  }
}

export const hasHostnameMatch = (text, rules) => !hostnameMatches(text, rules).next().done;

export function hasOutboundHostname(text, rules) {
  // Decode ASCII percent-escapes conservatively, even alongside malformed escapes.
  const decoded = text.replace(/%([0-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return hasHostnameMatch(text, rules) || hasHostnameMatch(decoded, rules);
}

export function eligibleReaderUrl(value, rules = []) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const decoded = decodeURIComponent(url.href);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
      !isIP(host.replace(/^\[|\]$/g, "")) && host.includes(".") &&
      !/\.(?:localhost|local|internal|lan|test|invalid|home\.arpa)$/.test(host) &&
      !hasHostnameMatch(decoded, rules);
  } catch {
    return false;
  }
}
