import { readFile } from "node:fs/promises";

export function parseEnvironmentFile(value) {
  const parsed = {};
  for (const rawLine of String(value || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = normalized.indexOf("=");
    if (separator < 1) continue;
    const key = normalized.slice(0, separator).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key)) continue;
    let setting = normalized.slice(separator + 1).trim();
    if (
      setting.length >= 2 &&
      ((setting.startsWith('"') && setting.endsWith('"')) ||
        (setting.startsWith("'") && setting.endsWith("'")))
    )
      setting = setting.slice(1, -1);
    parsed[key] = setting;
  }
  return parsed;
}

export async function loadEnvironmentFile(path, { override = false } = {}) {
  let content;
  try {
    content = await readFile(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  for (const [key, value] of Object.entries(parseEnvironmentFile(content)))
    if (override || process.env[key] === undefined) process.env[key] = value;
  return true;
}
