import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { connectionKeys } from "./connections.mjs";
import { eligibleReaderUrl, normalizeHostnameRules } from "./hostname-masks.mjs";
import { scanSensitive } from "./privacy.mjs";

test("exact hostname and subdomain masks honor DNS label boundaries", () => {
  const exact = normalizeHostnameRules([{ hostname: "Build.Example.TEST." }]);
  const text = "Build.Example.TEST:443; west.build.example.test; build.example.test.evil.net; x-build.example.test";
  assert.equal(scanSensitive(text, { hostnameMasks: exact }).sanitized,
    "[HOSTNAME_0001]:443; west.build.example.test; build.example.test.evil.net; x-build.example.test");
  const tree = normalizeHostnameRules([{ ...exact[0], includeSubdomains: true }]);
  assert.match(scanSensitive(text, { hostnameMasks: tree }).sanitized, /\[HOSTNAME_0002\]/);
  assert.throws(() => normalizeHostnameRules([{ hostname: "https://build.example.test" }]));
  assert.equal(eligibleReaderUrl("https://build.example.test/a", tree), false);
  assert.equal(eligibleReaderUrl("https://example.com/doc?host=build%2eexample.test", tree), false);
  assert.equal(eligibleReaderUrl("http://127.0.0.1/settings", tree), false);
  assert.equal(eligibleReaderUrl("https://example.com/docs", tree), true);
});

test("the app shares encrypted connection setup and hostname protection with the CLI", async t => {
  const folder = await mkdtemp(join(tmpdir(), "lean-desk-isolated-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const key of [...Object.keys(connectionKeys), "LM_STUDIO_URL", "LM_STUDIO_CLOUDFLARE_URL", "OLLAMA_URL", "PRIVACY_LEDGER_KEY"])
    delete process.env[key];
  process.env.NODE_ENV = "test-import";
  process.env.LEAN_DESK_DATA_DIR = folder;
  const { handleApi, sha256 } = await import("./server.mjs");
  async function request(method, path, value, expected = 200) {
    const req = Readable.from(value === undefined ? [] : [Buffer.from(JSON.stringify(value))]);
    req.method = method;
    req.headers = {};
    let code, body;
    const res = { setHeader() {}, writeHead(status) { code = status; }, end(data) { body = JSON.parse(data); } };
    await handleApi(req, res, new URL(path, "http://localhost"), { detectPrivacy: async () => [] });
    assert.equal(code, expected, body?.detail);
    return body;
  }
  const cli = (...args) => execFileSync(process.execPath, ["cli.mjs", "--data-dir", folder, ...args], {
    encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, LEAN_DESK_PRIVACY_PYTHON: join(folder, "missing-python") },
  });
  const privateHost = "edge.example.net";
  const fakeKey = "fixture-grok-key-never-shown-in-settings";
  const model = "fixture-grok";
  const local = "gemma-fixture-31b";
  const captures = { frontier: [], queries: [], urls: [] };
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.port === "1234") {
      if (url.pathname === "/v1/models") return Response.json({ data: [{ id: local }] });
      if (url.pathname === "/api/v1/models") return Response.json({ models: [] });
      if (url.pathname === "/v1/chat/completions")
        return Response.json({ choices: [{ message: { content: `Use ${privateHost} for staging.` } }] });
    }
    if (url.port === "11434") return new Response(null, { status: 404 });
    if (url.href === "https://api.x.ai/v1/models") {
      assert.equal(init.headers.authorization, `Bearer ${fakeKey}`);
      return Response.json({ data: [{ id: model }] });
    }
    if (url.href === "https://api.x.ai/v1/responses") {
      assert.equal(init.headers.authorization, `Bearer ${fakeKey}`);
      const body = JSON.parse(init.body);
      captures.frontier.push(body);
      const marker = body.input.match(/\[HOSTNAME_\d{4}\]/)?.[0];
      return Response.json({ output_text: `Use ${marker}.` });
    }
    if (url.href === "https://google.serper.dev/search") {
      assert.equal(init.headers["X-API-KEY"], "fixture-search");
      captures.queries.push(JSON.parse(init.body));
      return Response.json({ organic: [
        { title: "Private", link: `https://west.${privateHost}/private` },
        { title: "Public", link: "https://www.example.com/about" },
      ] });
    }
    if (url.href === "https://api.firecrawl.dev/v2/scrape") {
      assert.equal(init.headers.authorization, "Bearer fixture-crawl");
      captures.urls.push(JSON.parse(init.body).url);
      return Response.json({ data: { markdown: "Fictional public content." } });
    }
    assert.fail(`Unexpected network request: ${url.origin}${url.pathname}`);
  });

  const clean = await request("GET", "/api/connections");
  assert.equal(clean.endpoints.cloudflareUrl, "");
  assert.ok(clean.keys.every(key => !key.configured));
  const saved = await request("PATCH", "/api/connections", { keys: {
    XAI_API_KEY: fakeKey, SERPER_API_KEY: "fixture-search", FIRECRAWL_API_KEY: "fixture-crawl",
  } });
  assert.equal(saved.keys.find(key => key.name === "XAI_API_KEY").configured, true);
  assert.ok(!JSON.stringify(saved).includes(fakeKey));
  assert.ok(!(await readFile(join(folder, "workspace.sqlite-wal"))).includes(fakeKey));
  assert.ok(JSON.parse(cli("connections")).keys.find(key => key.name === "XAI_API_KEY").saved);
  const status = await request("GET", "/api/connections/test");
  assert.ok(status.local.models.includes(local));
  assert.ok(status.external.find(provider => provider.id === "grok").online);
  await request("PATCH", "/api/connections", { cloudflareUrl: "https://user:key@example.com" }, 400);

  const seeded = await request("POST", "/api/chat", { model: local, message: "Describe staging" });
  const makeReview = async message => (await request("POST", "/api/chat", {
    model: "frontier", conversationId: seeded.conversationId, message,
  }, 202)).privacy;
  const unmasked = await makeReview("Review the staging plan.");
  assert.match(unmasked.outbound.text, /edge\.example\.net/);
  cli("mask", "add", privateHost, "--subdomains");
  assert.match((await request("POST", "/api/privacy/scan", { text: "Use edge.example.net" })).sanitized,
    /\[HOSTNAME_0001\]/);
  const approve = (preview, expected = 200) => request("POST", "/api/frontier/execute", {
    reviewId: preview.id, approvalId: preview.outbound.approvalId,
    provider: "grok", model, approved: true,
  }, expected);
  await approve(unmasked, 409);
  assert.equal(captures.frontier.length, 0);

  const preview = await makeReview(`Explain the purpose of ${privateHost}.`);
  assert.equal(preview.outbound.historyMessages, 2);
  assert.match(preview.outbound.text, /Assistant: Use \[HOSTNAME_0001\]/);
  assert.match(preview.outbound.text, /purpose of \[HOSTNAME_0001\]/);
  assert.ok(!preview.outbound.text.includes(privateHost));
  const sent = await approve(preview);
  assert.deepEqual(captures.frontier, [{ model, instructions: preview.outbound.system, input: preview.outbound.text, store: false }]);
  assert.equal(sent.answer, `Use ${privateHost}.`);
  assert.equal(sent.privacyReceipt.outboundSha256, sha256(preview.outbound.text));
  assert.ok(!cli("receipts", sent.conversationId).includes(privateHost));
  assert.throws(() => cli("chat", "--preview", `Review ${privateHost}`),
    /Presidio \+ spaCy scanner is unavailable/);
  assert.equal(captures.frontier.length, 1);

  await request("POST", "/api/chat", { model: local, webSearchMode: "on", deepReadMode: "on",
    message: `Compare public documentation with ${privateHost}, and deep read https://west.${privateHost}/internal and https://www.example.com/about`,
  });
  assert.equal(captures.queries.length, 1);
  assert.ok(!captures.queries[0].q.includes(privateHost));
  assert.ok(!captures.queries[0].q.includes("/internal"));
  assert.deepEqual(captures.urls, ["https://www.example.com/about"]);
  await request("POST", "/api/chat", { model: local, webSearchMode: "on",
    message: "Find edge%2eexample%2enet in documentation",
  }, 422);
  assert.equal(captures.queries.length, 1);
  await request("PATCH", "/api/connections", { keys: { XAI_API_KEY: null } });
  assert.equal((await request("GET", "/api/connections")).keys.find(key => key.name === "XAI_API_KEY").configured, false);
});
