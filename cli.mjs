#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { stdin, stdout } from "node:process";
import { loadEnvironmentFile } from "./desktop/env.mjs";
import { connectionKeys } from "./connections.mjs";
import { normalizeHostnameRules } from "./hostname-masks.mjs";

const help = `Lean Desk CLI
  lean-desk connections [--test]
  lean-desk setup [--lm-studio URL] [--ollama URL] [--tunnel URL] [--mode auto|direct|cloudflare]
  lean-desk setup --set-key VARIABLE | --clear-key VARIABLE
  lean-desk mask list | add HOST [--subdomains] | remove HOST
  lean-desk templates
  lean-desk privacy-check
  lean-desk scan [--template ID] [--file FILE | text | stdin]
  lean-desk models [--external]
  lean-desk chat [text | --file FILE | stdin] [--model MODEL] [--conversation UUID] [--web] [--deep-read]
  lean-desk chat ... --provider ID --model MODEL [--preview] [--protect TEXT] [--template ID]
  lean-desk receipts UUID

Options: --data-dir DIRECTORY (or LEAN_DESK_DATA_DIR), --help.
Frontier sends require typing “send” in a terminal after reviewing the full snapshot.
Use --preview for a no-send run. Provider keys are entered in a hidden terminal prompt.`;

const options = {
  "data-dir": { type: "string" }, file: { type: "string" }, model: { type: "string" },
  provider: { type: "string" }, conversation: { type: "string" }, template: { type: "string" },
  "lm-studio": { type: "string" }, ollama: { type: "string" }, tunnel: { type: "string" }, mode: { type: "string" },
  "set-key": { type: "string" }, "clear-key": { type: "string" },
  protect: { type: "string", multiple: true },
  test: { type: "boolean" }, subdomains: { type: "boolean" }, external: { type: "boolean" },
  web: { type: "boolean" }, "deep-read": { type: "boolean" }, preview: { type: "boolean" }, help: { type: "boolean", short: "h" },
};

function profileRoot() {
  if (process.env.LEAN_DESK_APP_DATA_DIR) return resolve(process.env.LEAN_DESK_APP_DATA_DIR);
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Lean Desk");
  if (process.platform === "win32") return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Lean Desk");
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "Lean Desk");
}

async function ask(prompt, hidden = false) {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error("Open an interactive terminal for this action.");
  const quiet = new Writable({ write(_chunk, _encoding, done) { done(); } });
  if (hidden) stdout.write(prompt);
  const terminal = createInterface({ input: stdin, output: hidden ? quiet : stdout, terminal: true });
  try { return await terminal.question(hidden ? "" : prompt); }
  finally { terminal.close(); if (hidden) stdout.write("\n"); }
}

async function rawInputText(file, words) {
  if (file && words.length) throw new Error("Supply a file or text, not both.");
  if (file) return readFile(file, "utf8");
  if (words.length) return words.join(" ");
  if (stdin.isTTY) throw new Error("Supply prompt text, a UTF-8 file, or piped input.");
  const chunks = [];
  let size = 0;
  for await (const chunk of stdin) {
    size += chunk.length;
    if (size > 10_000_000) throw new Error("Input is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function inputText(file, words) {
  // Treat Windows files, clipboard input, and Unix text identically before detection.
  return (await rawInputText(file, words)).replace(/\r\n?/g, "\n");
}

const json = value => console.log(JSON.stringify(value, null, 2));
// Model output and previews are untrusted; do not let terminal escapes run.
const safeOutput = value => String(value ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

async function main() {
  const { values: flags, positionals } = parseArgs({ options, allowPositionals: true });
  const [command, ...args] = positionals;
  if (!command || command === "help" || flags.help) return console.log(help);
  const home = profileRoot();
  const data = resolve(flags["data-dir"] || process.env.LEAN_DESK_DATA_DIR || join(home, "workspace-data"));
  if (!flags["data-dir"] && !process.env.LEAN_DESK_DATA_DIR)
    await loadEnvironmentFile(join(home, "lean-desk.env"));
  else if (data === join(home, "workspace-data"))
    await loadEnvironmentFile(join(dirname(data), "lean-desk.env"));
  process.env.LEAN_DESK_DATA_DIR = data;
  process.env.NODE_ENV = "test-import";
  const { handleApi } = await import("./server.mjs");

  async function call(path, method = "GET", payload) {
    const req = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]);
    req.method = method;
    req.headers = {};
    let status, body;
    const res = { setHeader() {}, writeHead(code) { status = code; }, end(output) { body = output; } };
    await handleApi(req, res, new URL(path, "http://localhost"));
    const result = JSON.parse(body || "{}");
    if (status >= 400) throw new Error(result.detail || `Request failed (${status})`);
    return result;
  }

  if (command === "connections") return json(await call(flags.test ? "/api/connections/test" : "/api/connections"));
  if (command === "setup") {
    const changes = { keys: {} };
    for (const [name, flag] of Object.entries({ lmStudioUrl: "lm-studio", ollamaUrl: "ollama", cloudflareUrl: "tunnel", connectionMode: "mode" }))
      if (flags[flag] !== undefined) changes[name] = flags[flag];
    for (const name of [flags["set-key"], flags["clear-key"]].filter(Boolean))
      if (!Object.hasOwn(connectionKeys, name)) throw new Error("Unknown connection variable. Run `lean-desk connections` for the list.");
    if (flags["set-key"] && flags["clear-key"]) throw new Error("Set or clear one key at a time.");
    if (flags["set-key"]) changes.keys[flags["set-key"]] = await ask(`${flags["set-key"]}: `, true);
    if (flags["clear-key"]) changes.keys[flags["clear-key"]] = null;
    return json(await call("/api/connections", "PATCH", changes));
  }
  if (command === "mask") {
    const [action = "list", hostname] = args;
    const { rules } = await call("/api/privacy/hostnames");
    if (action === "list") return json(rules);
    if (!["add", "remove"].includes(action) || !hostname) throw new Error("Use mask add HOST or mask remove HOST.");
    const [updated] = normalizeHostnameRules([{ hostname, includeSubdomains: flags.subdomains }]);
    const next = rules.filter(item => item.hostname !== updated.hostname);
    if (action === "add") next.push(updated);
    return json((await call("/api/privacy/hostnames", "PUT", { rules: next })).rules);
  }
  if (command === "privacy-check") {
    const result = await call("/api/privacy/detector");
    if (!result.ready) throw new Error(result.detail);
    return json(result);
  }
  if (command === "scan") {
    const { sanitized } = await call("/api/privacy/scan", "POST", { text: await inputText(flags.file, args), templateId: flags.template });
    return console.log(safeOutput(sanitized));
  }
  if (command === "templates") return json((await call("/api/privacy/templates")).templates.map(({ id, name, profile, builtin }) => ({ id, name, profile, builtin })));
  if (command === "models") return json(await call(flags.external ? "/api/frontier/models" : "/api/models"));
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (command === "receipts") {
    if (!uuid.test(args[0] || "")) throw new Error("Supply a conversation UUID.");
    return json((await call(`/api/conversations/${args[0]}/privacy-ledger`)).receipts);
  }
  if (command !== "chat") throw new Error("Unknown command. Run `lean-desk --help`.");
  if (flags.conversation && !uuid.test(flags.conversation)) throw new Error("Enter a conversation UUID.");
  if (flags.provider && !flags.model) throw new Error("Supply --model with --provider (see `lean-desk models --external`).");
  if (flags.provider && (flags.web || flags["deep-read"])) throw new Error("Web tools are not combined with frontier chat in Lean Desk.");
  if (flags.provider || flags.preview) {
    const { config } = await call("/api/config");
    if (config.experienceMode === "local-user" || config.frontierPolicy === "never" || config.routingMode === "always-local")
      throw new Error("Frontier is not available under this workspace policy.");
  }
  const message = await inputText(flags.file, args);
  const result = await call("/api/chat", "POST", {
    message, model: flags.provider || flags.preview ? "frontier" : flags.model || "auto", conversationId: flags.conversation,
    templateId: flags.template,
    webSearchMode: flags.web || flags["deep-read"] ? "on" : "off", deepReadMode: flags["deep-read"] ? "on" : "off",
  });
  if (!result.approvalRequired) {
    if (flags.provider || flags.preview) throw new Error("Frontier is not available under this workspace policy.");
    console.log(safeOutput(result.answer));
    if (result.conversationId) console.error(`Conversation: ${result.conversationId}`);
    return;
  }
  let review = result.privacy;
  if (flags.protect?.length) {
    ({ review } = await call(`/api/privacy/reviews/${review.id}`, "PATCH", {
      manualFindings: flags.protect.map(value => ({ type: "CONFIDENTIAL", value })),
    }));
  }
  console.log(safeOutput(`MASKING: ${review.ledger.newValues} new, ${review.ledger.reusedValues} reused, ${review.ledger.allowedValues} left visible\n\nSYSTEM INSTRUCTIONS\n${review.outbound.system}\n\nMODEL INPUT (${review.outbound.historyMessages} prior messages, ${review.outbound.summarizedMessages} condensed)\n${review.outbound.text}`));
  if (review.outbound.blocked) throw new Error("Send blocked: a known protected value remains in the preview.");
  if (flags.preview || !flags.provider || !stdin.isTTY || !stdout.isTTY) {
    console.error("Preview only. Nothing was sent to a frontier model.");
    return;
  }
  const confirmation = await ask(safeOutput(`\nSend this text to ${flags.provider} / ${flags.model}? Type send to approve: `));
  if (confirmation !== "send") return console.error("Cancelled. Nothing was sent.");
  const sent = await call("/api/frontier/execute", "POST", {
    reviewId: review.id, approvalId: review.outbound.approvalId, provider: flags.provider, model: flags.model, approved: true,
  });
  console.log(safeOutput(sent.answer));
  console.error(`Conversation: ${sent.conversationId}`);
}

main().catch(error => { console.error(safeOutput(error.message)); process.exitCode = 1; });
