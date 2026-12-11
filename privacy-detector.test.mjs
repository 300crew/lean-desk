import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { connectionKeys } from "./connections.mjs";
import { checkPrivacyDetector, detectWithPresidio, validateDetectorSpans } from "./privacy-detector.mjs";
import { scanSensitive } from "./privacy.mjs";

test("enhanced candidates respect exact UTF-16 offsets, profile, and mask precedence", () => {
  const text = "🔐 Avery Quinn called North River Analytics. Email: avery@example.test.";
  const span = (type, value) => {
    const start = text.indexOf(value);
    return { type, start, end: start + value.length, confidence: 0.85 };
  };
  const enhancedSpans = validateDetectorSpans(text, [
    span("PERSON", "Avery Quinn"), span("COMPANY", "North River Analytics"),
    span("PERSON", "avery"), // must not win over the containing deterministic email
  ]);
  assert.throws(() => validateDetectorSpans(text, [{ ...enhancedSpans[0], start: 1 }]), /unavailable/);
  const business = scanSensitive(text, { profile: "business", enhancedSpans });
  assert.match(business.sanitized, /🔐 \[(?:PERSON_0001|PARTY_0001_NAME)\] called \[(?:COMPANY_0001|PARTY_0001_COMPANY)\]/);
  assert.match(business.sanitized, /Email: \[(?:EMAIL_0001|PARTY_0001_EMAIL)\]/);
  assert.equal(business.occurrences.find(item => item.type === "COMPANY").source, "presidio");
  assert.match(scanSensitive(text, { profile: "personal", enhancedSpans }).sanitized, /North River Analytics/);
  const rule = { kind: "literal", value: "Avery Quinn", type: "CONFIDENTIAL", required: true };
  const withOverride = scanSensitive(text, { enhancedSpans, rules: [rule], allowedValues: ["Avery Quinn"] });
  assert.match(withOverride.sanitized, /\[CONFIDENTIAL_0001\]/);
  assert.doesNotMatch(withOverride.sanitized, /Avery Quinn/);
});

test("only a successful enhanced scan can create a frontier preview or send a web query", async t => {
  const data = await mkdtemp(join(tmpdir(), "lean-desk-hybrid-test-"));
  t.after(() => rm(data, { recursive: true, force: true }));
  for (const key of [...Object.keys(connectionKeys), "LM_STUDIO_CLOUDFLARE_URL", "PRIVACY_LEDGER_KEY"])
    delete process.env[key];
  process.env.NODE_ENV = "test-import";
  process.env.LEAN_DESK_DATA_DIR = data;
  process.env.LM_STUDIO_URL = "http://127.0.0.1:29181/v1";
  process.env.OLLAMA_URL = "http://127.0.0.1:29182/v1";
  process.env.OPENAI_API_KEY = "only-a-fixture";
  process.env.SERPER_API_KEY = "search-fixture";
  const python = process.env.LEAN_DESK_PRIVACY_PYTHON;
  process.env.LEAN_DESK_PRIVACY_PYTHON = join(data, "missing-python");
  const local = "local-test", model = "remote-test";
  const wire = [];
  let searchCalls = 0;
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.port === "29181" && url.pathname === "/v1/models") return Response.json({ data: [{ id: local }] });
    if (url.port === "29181" && url.pathname === "/v1/chat/completions")
      return Response.json({ choices: [{ message: { content: "🛠️ Avery Quinn signed for North River Analytics LLC." } }] });
    if (["29181", "29182"].includes(url.port)) return new Response(null, { status: 404 });
    if (url.href === "https://api.openai.com/v1/models") return Response.json({ data: [{ id: model }] });
    if (url.href === "https://api.openai.com/v1/responses") {
      wire.push(JSON.parse(init.body));
      return Response.json({ output_text: wire.at(-1).input.match(/\[(?:PERSON_\d+|PARTY_\d+_NAME)\]/)[0] + " signed." });
    }
    if (url.href === "https://google.serper.dev/search") {
      searchCalls++;
      assert.doesNotMatch(JSON.parse(init.body).q, /Avery Quinn/);
      return Response.json({ organic: [] });
    }
    assert.fail(`Unexpected network: ${url.origin}`);
  });
  const { handleApi, sha256 } = await import("./server.mjs");
  async function request(path, value, expected = 200, detectPrivacy) {
    const req = Readable.from(value === undefined ? [] : [Buffer.from(JSON.stringify(value))]);
    req.method = value === undefined ? "GET" : "POST";
    req.headers = {};
    let code, body;
    const res = { setHeader() {}, writeHead(status) { code = status; }, end(data) { body = JSON.parse(data); } };
    await handleApi(req, res, new URL(path, "http://localhost"), detectPrivacy && { detectPrivacy });
    assert.equal(code, expected, body?.detail);
    return body;
  }
  const seeded = await request("/api/chat", { model: local, message: "Summarize the fictional inspection." });
  const payload = { model: "frontier", conversationId: seeded.conversationId, message: "Who signed the report?" };
  assert.equal((await request("/api/privacy/detector")).ready, false);
  assert.equal((await request("/api/chat", payload, 503)).code, "privacy-detector");
  assert.equal((await request("/api/chat", { model: local, message: "Find the owner.", webSearchMode: "on" }, 503)).code, "privacy-detector");
  assert.equal(wire.length, 0);
  assert.equal(searchCalls, 0);
  assert.equal((await request("/api/privacy/scan", { text: "Scan a synthetic sentence." }, 503)).code, "privacy-detector");

  const actual = process.env.LEAN_DESK_TEST_PRESIDIO === "1";
  if (actual) {
    if (python) process.env.LEAN_DESK_PRIVACY_PYTHON = python;
    else delete process.env.LEAN_DESK_PRIVACY_PYTHON;
    assert.equal((await checkPrivacyDetector()).ready, true);
  }
  const detect = actual ? detectWithPresidio : async text => [
    ["PERSON", "Avery Quinn"], ["COMPANY", "North River Analytics LLC"],
  ].flatMap(([type, value]) => {
    const start = text.indexOf(value);
    return start < 0 ? [] : [{ type, start, end: start + value.length, confidence: 0.85 }];
  });
  const { privacy } = await request("/api/chat", payload, 202, detect);
  assert.match(privacy.outbound.text, /Assistant: 🛠️ \[(?:PERSON_0001|PARTY_0001_NAME)\] signed for \[(?:COMPANY_0001|PARTY_0001_COMPANY)\]/);
  assert.doesNotMatch(privacy.outbound.text, /Avery Quinn|North River Analytics/);
  const sent = await request("/api/frontier/execute", {
    approved: true, reviewId: privacy.id, approvalId: privacy.outbound.approvalId, provider: "openai", model,
  });
  assert.equal(wire.length, 1);
  assert.equal(wire[0].input, privacy.outbound.text);
  assert.equal(wire[0].instructions, privacy.outbound.system);
  assert.equal(sent.privacyReceipt.outboundSha256, sha256(privacy.outbound.text));
  assert.equal(sent.answer, "Avery Quinn signed.");
  assert.match(sent.privacy.protectedAnswer, /^\[(?:PERSON_0001|PARTY_0001_NAME)\] signed\.$/);
  assert.equal(sent.privacyReceipt.identityMappingSent, false);
  await request("/api/chat", { model: local, message: "Find public references to Avery Quinn.", webSearchMode: "on" }, 200, detect);
  assert.equal(searchCalls, 1);
  if (actual) {
    const value = execFileSync(process.execPath, ["cli.mjs", "--data-dir", data, "scan", "Avery Quinn reviewed the file."],
      { encoding: "utf8", timeout: 20_000 });
    assert.match(value, /\[PERSON_0001\] reviewed/);
    const fixture = await readFile(new URL("./examples/fictional-contract.txt", import.meta.url), "utf8");
    const contract = join(data, "Windows agreement.txt");
    await writeFile(contract, fixture.replace(/\r?\n/g, "\r\n"));
    const preview = execFileSync(process.execPath, ["cli.mjs", "--data-dir", data, "chat", "--preview", "--file", contract],
      { encoding: "utf8", timeout: 20_000, stdio: "pipe" });
    assert.match(preview, /MODEL INPUT/);
    assert.match(preview, /\[(?:PERSON_\d+|PARTY_\d+_NAME)\] signed the inspection report/);
    assert.doesNotMatch(preview, /Avery Quinn|Olivia Mercer|North River Analytics|olivia\.mercer@example\.test|\\u000d/);
  }
});
