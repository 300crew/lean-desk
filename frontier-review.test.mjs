import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("frontier approval binds the full fictional contract, earlier replies, and system instructions", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "lean-desk-frontier-review-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  process.env.NODE_ENV = "test-import";
  process.env.LEAN_DESK_DATA_DIR = dataDir;
  process.env.LM_STUDIO_URL = "http://127.0.0.1:25123/v1";
  process.env.OLLAMA_URL = "http://127.0.0.1:25124/v1";
  process.env.OPENAI_API_KEY = "fixture-key";
  for (const key of ["CLAUDE_API_KEY", "GEMINI_API_KEY", "PERPLEXITY_API_KEY", "DEEPSEEK_API_KEY", "XAI_API_KEY", "PRIVACY_LEDGER_KEY"])
    delete process.env[key];

  const localModel = "google/gemma-4-e4b";
  const frontierModel = "fixture-frontier";
  const priorReply = "Olivia Mercer handles the inspection and has five days to sign off.";
  const providerRequests = [];
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.origin === "http://127.0.0.1:25123") {
      if (url.pathname === "/v1/models") return Response.json({ data: [{ id: localModel }] });
      if (url.pathname === "/api/v1/models") return Response.json({ models: [] });
      if (url.pathname === "/v1/chat/completions")
        return Response.json({ choices: [{ message: { content: priorReply } }] });
    }
    if (url.origin === "http://127.0.0.1:25124") return new Response(null, { status: 404 });
    if (url.href === "https://api.openai.com/v1/models")
      return Response.json({ data: [{ id: frontierModel }] });
    if (url.href === "https://api.openai.com/v1/responses") {
      const body = JSON.parse(init.body);
      providerRequests.push(body);
      const name = body.input.match(/\[(?:PERSON_\d{4}|PARTY_\d{4}_NAME)\] handles the inspection/)?.[0];
      assert.ok(name, "the name in the local reply must be masked before dispatch");
      return Response.json({ output_text: `${name}.` });
    }
    assert.fail(`Unexpected network request in isolated test: ${url.origin}${url.pathname}`);
  });

  const { createWorkspaceServer, sha256 } = await import("./server.mjs");
  const app = createWorkspaceServer({ detectPrivacy: async () => [] });
  const listening = once(app, "listening");
  app.listen(0, "127.0.0.1");
  await listening;
  t.after(() => new Promise((resolve) => app.close(resolve)));
  const baseUrl = `http://127.0.0.1:${app.address().port}`;
  async function api(path, body, status = 200, method = "POST") {
    const response = await realFetch(baseUrl + path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    assert.equal(response.status, status, result.detail);
    return result;
  }
  const localChat = (message, options = {}) => api("/api/chat", {
    model: localModel, webSearchMode: "off", message, ...options,
  });
  const review = async (conversationId) => (await api("/api/chat", {
    model: "frontier", conversationId, message: "Which party handles the inspection?",
  }, 202)).privacy;
  const send = (preview, status = 200, changes = {}) => api("/api/frontier/execute", {
    reviewId: preview.id,
    approvalId: preview.outbound.approvalId,
    provider: "openai",
    model: frontierModel,
    approved: true,
    ...changes,
  }, status);

  await t.test("paint a missed name from the prior assistant reply before sending", async () => {
    const seeded = await localChat("Summarize the fictional inspection contract.");
    assert.equal(seeded.answer, priorReply);
    const original = await review(seeded.conversationId);
    assert.equal(original.outbound.historyMessages, 2);
    assert.ok(original.sourceText.includes(priorReply), "history is available to paint");
    assert.ok(original.outbound.text.includes(`Assistant: ${priorReply}`), "the missed value is visible before approval");
    assert.ok(original.outbound.text.includes("Current request:\nWhich party handles the inspection?"));
    await send(original, 400, { approved: false });
    assert.equal(providerRequests.length, 0);

    const { review: painted } = await api(`/api/privacy/reviews/${original.id}`, {
      manualFindings: [{ value: "Olivia Mercer", type: "PERSON" }],
    }, 200, "PATCH");
    assert.match(painted.outbound.text, /Assistant: \[PERSON_0001\] handles the inspection/);
    assert.ok(!painted.outbound.text.includes("Olivia Mercer"));
    assert.notEqual(original.outbound.approvalId, painted.outbound.approvalId);
    await send(original, 409);
    await send(painted, 409, { approvalId: undefined });
    assert.equal(providerRequests.length, 0);

    const completed = await send(painted);
    assert.deepEqual(providerRequests[0], {
      model: frontierModel, input: painted.outbound.text, instructions: painted.outbound.system, store: false,
    });
    assert.equal(completed.answer, "Olivia Mercer handles the inspection.");
    assert.equal(completed.privacyReceipt.outboundSha256, sha256(painted.outbound.text));
    assert.equal(completed.privacyReceipt.historyMessages, 2);
    await send(painted, 410);
    assert.equal(providerRequests.length, 1);
  });

  await t.test("recognize a labeled name across turns and omit earlier attachment filenames", async () => {
    const { attachment } = await api("/api/uploads", {
      name: "Private Client - Olivia Mercer.txt",
      mime: "text/plain",
      data: Buffer.from("Client: Olivia Mercer\nEmail: olivia@example.test\n\nThe inspection is due Friday.").toString("base64"),
    });
    const seeded = await localChat("Summarize the attached fictional contract.", { attachmentIds: [attachment.id] });
    const preview = await review(seeded.conversationId);
    assert.match(preview.outbound.text, /Client: \[PARTY_0001_NAME\]/);
    assert.match(preview.outbound.text, /Assistant: \[PARTY_0001_NAME\] handles the inspection/);
    assert.ok(preview.outbound.text.includes("document-1.txt"));
    assert.ok(!/Private Client|Olivia Mercer|olivia@example\.test/.test(preview.outbound.text));
    const priorName = preview.occurrences.find(({ value }) => value === "Olivia Mercer");
    const { review: incomplete } = await api(`/api/privacy/reviews/${preview.id}`, {
      overrides: [{ id: priorName.id, active: false }],
    }, 200, "PATCH");
    assert.equal(incomplete.outbound.blocked, true);
    await send(incomplete, 409);
    assert.equal(providerRequests.length, 1);
    const { review: protectedAgain } = await api(`/api/privacy/reviews/${preview.id}`, {
      overrides: [],
    }, 200, "PATCH");
    await send(protectedAgain);

    const followUp = await review(seeded.conversationId);
    assert.equal(followUp.outbound.historyMessages, 4);
    assert.equal(followUp.outbound.blocked, false);
    await localChat("The deadline changed after creating the approval preview.", { conversationId: seeded.conversationId });
    const stale = await send(followUp, 409);
    assert.match(stale.detail, /conversation changed/);
    assert.equal(providerRequests.length, 2);
  });
});
