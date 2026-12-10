import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { connectionKeys } from "./connections.mjs";

test("a long fictional contract retains stable masks and reviews only new or exposed values", async t => {
  const data = await mkdtemp(join(tmpdir(), "lean-desk-long-contract-"));
  for (const key of [...Object.keys(connectionKeys), "LM_STUDIO_CLOUDFLARE_URL", "PRIVACY_LEDGER_KEY"])
    delete process.env[key];
  process.env.NODE_ENV = "test-import";
  process.env.LEAN_DESK_DATA_DIR = data;
  process.env.LM_STUDIO_URL = "http://127.0.0.1:28341/v1";
  process.env.OLLAMA_URL = "http://127.0.0.1:28342/v1";
  process.env.OPENAI_API_KEY = "only-a-fixture";
  const person = "Olivia Mercer", email = "olivia.mercer@example.test", project = "Blue Quarry Orchard";
  const secondary = "Selena Brooks", phone = "202-555-0144", optional = "Track Demo Batch";
  const model = "fictional-contract-model";
  const local = "small-local-mock";
  const rawHost = "west.staging.example.net";
  const knownPrivate = [person, email, project, secondary, phone, rawHost, "Quasar-Linen-418"];
  const realFetch = globalThis.fetch;
  const wire = [];
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === "https://api.openai.com/v1/models") return Response.json({ data: [{ id: model }] });
    if (url.href === "https://api.openai.com/v1/responses") {
      const body = JSON.parse(init.body);
      wire.push(body);
      for (const value of knownPrivate) assert.ok(!body.input.toLowerCase().includes(value.toLowerCase()), `raw fixture escaped: ${value}`);
      assert.match(body.input, /\[PARTY_0001_NAME\]/);
      return Response.json({ output_text: "[PARTY_0001_NAME] signs the fictional inspection report." });
    }
    if (url.port === "28341" && url.pathname === "/v1/models") return Response.json({ data: [{ id: local }] });
    if (url.port === "28341" && url.pathname === "/v1/chat/completions") return Response.json({
      choices: [{ message: { content: `Contact: ${secondary}; Phone: ${phone}. Include the new details only if needed.` } }],
    });
    if (["28341", "28342"].includes(url.port)) return new Response(null, { status: 404 });
    assert.fail(`Unexpected external request: ${url.origin}${url.pathname}`);
  });
  const { createWorkspaceServer, sha256 } = await import("./server.mjs");
  const app = createWorkspaceServer({ detectPrivacy: async () => [] });
  const listening = once(app, "listening");
  app.listen(0, "127.0.0.1");
  await listening;
  t.after(async () => { await new Promise(resolve => app.close(resolve)); await rm(data, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${app.address().port}`;
  async function api(method, path, input, status = 200) {
    const response = await realFetch(origin + path, {
      method, signal: AbortSignal.timeout(10000),
      ...(input === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(input) }),
    });
    const body = await response.json();
    assert.equal(response.status, status, body.detail);
    return body;
  }
  const { template } = await api("POST", "/api/privacy/templates", { name: "Fictional facilities contract", profile: "legal", rules: [
    { kind: "literal", value: project, type: "CONFIDENTIAL", required: true },
    { kind: "hostname", value: "staging.example.net", includeSubdomains: true, required: true },
    { kind: "literal", value: optional, type: "CONFIDENTIAL", required: false },
  ] }, 201);
  let conversationId;
  const review = async (message, extra = {}) => (await api("POST", "/api/chat", { model: "frontier", message, conversationId, ...extra }, 202)).privacy;
  async function approve(snapshot, expect = 200) {
    const before = wire.length;
    const result = await api("POST", "/api/frontier/execute", {
      approved: true, provider: "openai", model, reviewId: snapshot.id, approvalId: snapshot.outbound.approvalId,
    }, expect);
    if (expect === 200) {
      assert.equal(wire.length, before + 1);
      assert.equal(wire.at(-1).input, snapshot.outbound.text);
      assert.equal(wire.at(-1).instructions, snapshot.outbound.system);
      assert.equal(result.privacyReceipt.outboundSha256, sha256(snapshot.outbound.text));
      assert.equal(result.answer, `${person} signs the fictional inspection report.`);
      conversationId = result.conversationId;
    } else assert.equal(wire.length, before);
    return result;
  }

  const { attachment } = await api("POST", "/api/uploads", {
    name: `Private ${person}.txt`, mime: "text/plain", data: Buffer.from(
      `Client: ${person}; Email: ${email}.\n\nProject: ${project}. Facility hostname: ${rawHost}. Label: ${optional}.\n\nClause 4: A ten-day cure period follows written notice. Clause 7: An independent inspection closes the milestone.`,
    ).toString("base64"),
  });
  const first = await review("Review the fictional contract and its inspection requirements.", { templateId: template.id, attachmentIds: [attachment.id] });
  assert.equal(first.ledger.newValues, 5);
  assert.match(first.outbound.text, /\[PARTY_0001_EMAIL\]/);
  assert.doesNotMatch(first.outbound.text, /Private .*\.txt/);
  const office = first.occurrences.find(item => item.value === rawHost);
  assert.equal(office.required, true);
  const attempted = (await api("PATCH", `/api/privacy/reviews/${first.id}`, { overrides: [{ id: office.id, active: false }] })).review;
  assert.doesNotMatch(attempted.outbound.text, /west\.staging\.example\.net/);
  const initialReceipt = (await approve(attempted)).privacyReceipt;
  const ledgerPath = `/api/conversations/${conversationId}/privacy-ledger`;
  let longest;
  // Long enough to trigger protected history compaction, not just token reuse over a few turns.
  for (let i = 0; i < 20; i++) {
    const paragraph = "Check the milestone sequence, obligations, and change order process without inventing dates. ".repeat(12);
    const followUp = await review(`Turn ${i + 1}: Can ${person} revise the cure period for ${project}? ${paragraph}`);
    assert.equal(followUp.template.id, template.id);
    assert.equal(followUp.ledger.newValues, 0, `turn ${i + 1} should not re-review the same findings`);
    assert.equal(followUp.ledger.allowedValues, 0);
    assert.equal(followUp.ledger.reusedValues, 5);
    assert.match(followUp.outbound.request, /\[PARTY_0001_NAME\] revise the cure period/);
    assert.match(followUp.outbound.request, /\[CONFIDENTIAL_0001\]/);
    longest = followUp;
    await approve(followUp);
  }
  assert.equal(longest.outbound.historyMessages, 40);
  assert.ok(longest.outbound.summarizedMessages > 0);
  assert.match(longest.outbound.text, /Earlier conversation condensed locally/);
  assert.match(longest.outbound.text, /Clause 4: A ten-day cure period/);

  await api("POST", "/api/chat", { model: local, conversationId, message: "Give a fictional alternate contact." });
  const discovered = await review("Add the alternate contact to the annex.\nName: Iris Webb.");
  assert.equal(discovered.ledger.newValues, 3);
  assert.ok(discovered.occurrences.some(item => item.value === secondary && !item.unchanged));
  assert.ok(discovered.occurrences.some(item => item.value === phone && !item.unchanged));
  assert.ok(discovered.occurrences.filter(item => item.value === person).every(item => item.unchanged));
  assert.ok(!discovered.outbound.text.includes(secondary));
  await approve(discovered);
  const repeated = await review(`Follow up with ${secondary} on ${phone}.`);
  assert.equal(repeated.ledger.newValues, 0);

  const ledger = await api("GET", ledgerPath);
  const newRules = [{ action: "protect", type: "CONFIDENTIAL", value: "Quasar-Linen-418" }, { action: "allow", value: optional }];
  await api("PATCH", ledgerPath, { revision: ledger.revision, rules: newRules }, 400);
  await api("PATCH", ledgerPath, { revision: ledger.revision, rules: newRules, confirmAllow: true });
  await approve(repeated, 409);
  const edited = await review(`Keep work order Quasar-Linen-418 visible only locally. Include the harmless label ${optional} in the draft.`);
  assert.equal(edited.ledger.newValues, 1);
  assert.equal(edited.ledger.allowedValues, 1);
  assert.ok(edited.outbound.request.includes(optional));
  assert.ok(!edited.outbound.text.includes("Quasar-Linen-418"));
  const updatedReceipt = (await approve(edited)).privacyReceipt;
  assert.equal(updatedReceipt.allowedValues, 1);
  assert.ok(updatedReceipt.summarizedMessages > 0);

  const recovered = await api("GET", ledgerPath);
  assert.deepEqual(recovered.receipts.find(item => item.id === initialReceipt.id), initialReceipt);
  assert.equal(recovered.entries.find(item => item.value === person).token, "[PARTY_0001_NAME]");
  const staleTemplate = await review(`What is ${person} responsible for?`);
  await api("PUT", `/api/privacy/templates/${template.id}`, { ...template, name: "Fictional facilities contract v2",
    rules: template.rules.map(rule => rule.value === optional ? { ...rule, required: true } : rule),
  });
  await approve(staleTemplate, 409);
  const requiredAgain = await review(`Check the label ${optional} in the new template.`);
  assert.equal(requiredAgain.ledger.allowedValues, 0);
  assert.ok(!requiredAgain.outbound.text.includes(optional));
  await api("DELETE", `/api/privacy/templates/${template.id}`, undefined, 409);
  assert.equal(wire.length, 23);
});
