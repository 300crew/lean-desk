import { createHash } from "node:crypto";
import { hostnameMatches } from "./hostname-masks.mjs";

const profiles = {
  personal: new Set(["PERSON", "EMAIL", "PHONE", "ADDRESS", "DOB", "SSN", "DRIVER_LICENSE", "PASSPORT", "MEDICAL_RECORD", "INSURANCE_POLICY"]),
  business: new Set(["PERSON", "COMPANY", "EMAIL", "PHONE", "ADDRESS", "EIN", "BANK_ACCOUNT", "ROUTING_NUMBER", "PAYMENT_CARD", "SECRET", "EMPLOYEE_ID"]),
  legal: new Set(["PERSON", "COMPANY", "EMAIL", "PHONE", "ADDRESS", "DOB", "SSN", "DRIVER_LICENSE", "PASSPORT", "EIN", "BANK_ACCOUNT", "ROUTING_NUMBER", "PAYMENT_CARD", "CASE_ID", "MATTER_ID", "MEDICAL_RECORD", "INSURANCE_POLICY", "SECRET"]),
};
profiles.strict = new Set([...profiles.personal, ...profiles.business, ...profiles.legal, "IP_ADDRESS", "MAC_ADDRESS", "COORDINATES", "USERNAME"]);

export const privacyTypes = Object.freeze({
  PERSON: "Named person",
  COMPANY: "Company or organization",
  EMAIL: "Email address",
  PHONE: "Phone number",
  ADDRESS: "Complete address",
  DOB: "Date of birth",
  SSN: "Social Security number",
  DRIVER_LICENSE: "Driver license number",
  PASSPORT: "Passport number",
  EIN: "Employer identification number",
  BANK_ACCOUNT: "Bank account number",
  ROUTING_NUMBER: "Bank routing number",
  PAYMENT_CARD: "Payment card number",
  CASE_ID: "Legal case identifier",
  MATTER_ID: "Legal matter identifier",
  MEDICAL_RECORD: "Medical record number",
  INSURANCE_POLICY: "Insurance policy number",
  SECRET: "API key or token",
  EMPLOYEE_ID: "Employee identifier",
  IP_ADDRESS: "IP address",
  MAC_ADDRESS: "Device MAC address",
  COORDINATES: "Geographic coordinates",
  USERNAME: "Username",
  CONFIDENTIAL: "Confidential value",
  HOSTNAME: "Private hostname",
});

const rule = (type, label, confidence, pattern, options = {}) => ({ type, label, confidence, pattern, ...options });
const definitions = [
  rule("SSN", "Social Security number", 0.99, /\b\d{3}-\d{2}-\d{4}\b/g),
  rule("EMAIL", "Email address", 0.99, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi),
  rule("PHONE", "Phone number", 0.94, /(?<!\d)(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}(?!\d)/g),
  rule("PAYMENT_CARD", "Payment card number", 0.98, /\b(?:\d[ -]*?){13,19}\b/g, { validator: "luhn" }),
  rule("IP_ADDRESS", "IP address", 0.95, /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, { validator: "ip" }),
  rule("MAC_ADDRESS", "Device MAC address", 0.98, /\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b/gi),
  rule("COORDINATES", "Geographic coordinates", 0.89, /(?<!\d)-?(?:[0-8]?\d(?:\.\d+)?|90(?:\.0+)?)\s*,\s*-?(?:1[0-7]\d(?:\.\d+)?|\d?\d(?:\.\d+)?|180(?:\.0+)?)(?!\d)/g),
  rule("SECRET", "API key or token", 0.99, /\b(?:sk|key|token|secret|api)[-_][A-Za-z0-9_-]{16,}\b/gi),
  rule("ADDRESS", "Complete address", 0.93, /\b\d{1,6}\s+(?:[A-Z0-9.'’#-]+\s+){0,7}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Parkway|Pkwy|Highway|Hwy|Circle|Cir|Terrace|Ter|Way|Plaza|Place|Pl|Square|Sq)\b(?:,?\s+(?:Apt\.?|Unit|Suite|Ste|#)\s*[A-Z0-9-]+)?(?:,\s*[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,3},?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?)?/gi),
  rule("DOB", "Date of birth", 0.96, /\b(?:DOB|Date of Birth|Birth Date)\s*[:#-]?\s*((?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])[/-](?:19|20)\d{2})\b/gi, { capture: 1 }),
  rule("EIN", "Employer identification number", 0.98, /\b(?:EIN|Tax ID|FEIN)\s*[:#-]?\s*(\d{2}-\d{7})\b/gi, { capture: 1 }),
  rule("ROUTING_NUMBER", "Bank routing number", 0.97, /\b(?:Routing|ABA)(?:\s+Number)?\s*[:#-]?\s*(\d{9})\b/gi, { capture: 1 }),
  rule("BANK_ACCOUNT", "Bank account number", 0.95, /\b(?:Account|Acct)(?:\s+Number|\s+No\.?)?\s*[:#-]?\s*([A-Z0-9-]{6,24})\b/gi, { capture: 1 }),
  rule("DRIVER_LICENSE", "Driver license number", 0.94, /\b(?:Driver'?s? License|DL)(?:\s+Number|\s+No\.?)?\s*[:#-]?\s*([A-Z0-9-]{5,20})\b/gi, { capture: 1 }),
  rule("PASSPORT", "Passport number", 0.96, /\bPassport(?:\s+Number|\s+No\.?)?\s*[:#-]?\s*([A-Z0-9]{6,12})\b/gi, { capture: 1 }),
  rule("MEDICAL_RECORD", "Medical record number", 0.96, /\b(?:MRN|Medical Record)(?:\s+Number|\s+No\.?)?\s*[:#-]?\s*([A-Z0-9-]{5,24})\b/gi, { capture: 1 }),
  rule("INSURANCE_POLICY", "Insurance policy number", 0.94, /\b(?:Policy|Insurance)(?:\s+Number|\s+No\.?)?\s*[:#-]?\s*([A-Z0-9-]{5,30})\b/gi, { capture: 1 }),
  rule("EMPLOYEE_ID", "Employee identifier", 0.93, /\b(?:Employee|Worker)(?:\s+ID|\s+Number)\s*[:#-]?\s*([A-Z0-9-]{3,20})\b/gi, { capture: 1 }),
  rule("CASE_ID", "Legal case identifier", 0.93, /\b(?:Case|Docket)(?:\s+ID|\s+Number|\s+No\.?)\s*[:#-]?\s*([A-Z0-9-]{4,30})\b/gi, { capture: 1 }),
  rule("MATTER_ID", "Legal matter identifier", 0.93, /\bMatter(?:\s+ID|\s+Number|\s+No\.?)\s*[:#-]?\s*([A-Z0-9-]{4,30})\b/gi, { capture: 1 }),
  rule("USERNAME", "Username", 0.88, /\b(?:Username|User ID|Login)\s*[:#-]?\s*([A-Z0-9._-]{3,40})\b/gi, { capture: 1 }),
  rule("COMPANY", "Company or organization", 0.91, /\b(?:(?:Client|Vendor|Customer|Employer)\s+)?(?:Company|Organization|Business)\s*:\s*([A-Z][A-Za-z0-9&.'’-]*(?:\s+[A-Z][A-Za-z0-9&.'’-]*){0,6}\s+(?:LLC|L\.L\.C\.|Inc\.?|Corporation|Corp\.?|Company|Co\.?|Ltd\.?|LP|LLP))(?=\s*(?:[,;.!?]|\r?\n|$))/gi, { capture: 1 }),
  rule("COMPANY", "Company or organization", 0.86, /(?<![\p{L}\p{N}])(?:\p{Lu}[\p{L}\p{N}&'’.-]*[ \t]+){1,6}(?:LLC|LLP|PLLC|L\.L\.C\.?|Inc|Corp|Ltd)(?![\p{L}\p{N}])/gu),
  rule("PERSON", "Named person", 0.88, /\b(?:(?:New|Primary|Secondary|Vendor|Client|Customer|Project|Legal|Authorized)\s+)?(?:Name|Client|Customer|Vendor|Contact|Employee|Patient|Applicant|Attorney|Witness|Signer|Signatory|Representative|Owner|Principal|Project Manager)\s*:\s*([A-Z][a-z'’-]+(?:\s+(?:[A-Z]\.|[A-Z][a-z'’-]+)){1,3})(?=\s*(?:[,;.!?]|\r?\n|$))/gi, { capture: 1, validator: "person" }),
];

function validCandidate(definition, value) {
  if (definition.validator === "person")
    return value
      .split(/\s+/)
      .every((part) => /^[A-Z](?:\.|[a-z'’-]+)$/.test(part));
  if (definition.validator === "ip") return value.split(".").every((part) => Number(part) <= 255);
  if (definition.validator !== "luhn") return true;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double && (digit *= 2) > 9) digit -= 9;
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

const findingId = (type, start, end, value) => createHash("sha256").update(`${type}\0${start}\0${end}\0${value}`).digest("hex").slice(0, 14);

export function detectSensitiveText(text, { profile = "strict" } = {}) {
  const allowed = profiles[profile] || profiles.strict;
  const candidates = [];
  for (const definition of definitions.filter(({ type }) => allowed.has(type))) {
    for (const match of text.matchAll(definition.pattern)) {
      const value = definition.capture ? match[definition.capture] : match[0];
      if (!value || !validCandidate(definition, value)) continue;
      const start = match.index + (definition.capture ? match[0].indexOf(value) : 0);
      candidates.push({ id: findingId(definition.type, start, start + value.length, value), type: definition.type, label: definition.label, confidence: definition.confidence, value, start, end: start + value.length, active: true, source: "local-rule" });
    }
  }
  candidates.sort((a, b) => a.start - b.start || b.confidence - a.confidence || (b.end - b.start) - (a.end - a.start));
  const accepted = candidates.filter((candidate, index) => !candidates.slice(0, index).some((other) => candidate.start < other.end && candidate.end > other.start));
  const counters = new Map();
  const stable = new Map();
  return accepted.map((candidate) => {
    const key = `${candidate.type}\0${candidate.value.toLocaleLowerCase()}`;
    if (!stable.has(key)) {
      const next = (counters.get(candidate.type) || 0) + 1;
      counters.set(candidate.type, next);
      stable.set(key, `[${candidate.type}_${String(next).padStart(4, "0")}]`);
    }
    return { ...candidate, replacement: stable.get(key) };
  });
}

function manualCandidates(text, manualFindings = []) {
  const candidates = [];
  for (const item of manualFindings.slice(0, 50)) {
    const value = String(item.value || "").trim().slice(0, 500);
    const type = String(item.type || "CONFIDENTIAL").toUpperCase();
    if (value.length < 2 || !privacyTypes[type]) continue;
    let start = 0;
    while ((start = text.indexOf(value, start)) !== -1) {
      candidates.push({
        id: findingId(type, start, start + value.length, value),
        type,
        label: privacyTypes[type],
        confidence: 1,
        value,
        start,
        end: start + value.length,
        active: true,
        source: "manual-review",
      });
      start += value.length;
    }
  }
  return candidates;
}

export function* literalMaskMatches(text, value) {
  const literal = String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (literal) yield* text.matchAll(new RegExp(literal, "giu"));
}

function literalRuleCandidates(text, rules = []) {
  return rules.flatMap(rule => {
    const matches = rule.kind === "hostname"
      ? hostnameMatches(text, [{ hostname: rule.value, includeSubdomains: rule.includeSubdomains }])
      : literalMaskMatches(text, rule.value);
    return [...matches].map(match => ({
      id: findingId(rule.type, match.index, match.index + match[0].length, match[0]),
      start: match.index, end: match.index + match[0].length, value: match[0],
      type: rule.type, label: privacyTypes[rule.type], confidence: 1, active: true,
      source: rule.source || "template-rule", required: rule.required === true,
    }));
  }).sort((a, b) => b.value.length - a.value.length);
}

const normalizedValue = (value) =>
  String(value || "").trim().toLocaleLowerCase();

function detectedNameMentions(text, findings) {
  const names = new Map(
    findings.filter(({ type }) => type === "PERSON" || type === "COMPANY")
      .map((item) => [`${item.type}\0${normalizedValue(item.value)}`, item]),
  );
  return [...names.values()].flatMap((item) => {
    const escaped = item.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu");
    return [...text.matchAll(pattern)].map((match) => {
      const [value] = match;
      const start = match.index;
      const end = start + value.length;
      return { ...item, id: findingId(item.type, start, end, value), value, start, end, source: "matched-name" };
    });
  });
}

function ledgerCandidates(text, ledger = []) {
  const candidates = [];
  for (const item of ledger) {
    const value = String(item.value || "").trim().slice(0, 500);
    const type = String(item.type || "CONFIDENTIAL").toUpperCase();
    const replacement = String(item.token || "");
    if (
      value.length < 2 ||
      !privacyTypes[type] ||
      !/^\[(?:[A-Z][A-Z0-9_]*_\d{4}|PARTY_\d{4}_[A-Z][A-Z0-9_]*(?:_\d+)?)\]$/.test(
        replacement,
      )
    )
      continue;
    for (const match of literalMaskMatches(text, value)) {
      const start = match.index;
      candidates.push({
        id: findingId(type, start, start + match[0].length, match[0]),
        type,
        label: privacyTypes[type],
        confidence: 1,
        value: match[0],
        start,
        end: start + match[0].length,
        active: true,
        source: "conversation-ledger",
        replacement,
        remembered: true,
      });
    }
  }
  return candidates;
}

function assignPlaceholders(occurrences, ledger = []) {
  const counters = new Map();
  const stable = new Map();
  for (const item of ledger) {
    const match = String(item.token || "").match(
      /^\[([A-Z][A-Z0-9_]*)_(\d{4})\]$/,
    );
    if (!match) continue;
    const [, tokenType, tokenNumber] = match;
    counters.set(
      tokenType,
      Math.max(counters.get(tokenType) || 0, Number(tokenNumber)),
    );
    stable.set(
      `${String(item.type || tokenType).toUpperCase()}\0${normalizedValue(item.value)}`,
      item.token,
    );
  }
  return occurrences.map((candidate) => {
    const key = `${candidate.type}\0${candidate.value.toLocaleLowerCase()}`;
    if (candidate.remembered && candidate.replacement)
      stable.set(key, candidate.replacement);
    if (!stable.has(key)) {
      const next = (counters.get(candidate.type) || 0) + 1;
      counters.set(candidate.type, next);
      stable.set(key, `[${candidate.type}_${String(next).padStart(4, "0")}]`);
    }
    return { ...candidate, replacement: stable.get(key) };
  });
}

function applyPartyBundles(text, occurrences, ledger = []) {
  const ordered = [...occurrences].sort((left, right) => left.start - right.start);
  const people = ordered.filter(
    (occurrence) => occurrence.active !== false && occurrence.type === "PERSON",
  );
  let nextParty = ledger.reduce((highest, item) => {
    const match = String(item.token || "").match(
      /^\[PARTY_(\d{4})_[A-Z][A-Z0-9_]*\]$/,
    );
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  const supportedFields = new Map([
    ["EMAIL", "EMAIL"],
    ["PHONE", "PHONE"],
    ["ADDRESS", "ADDRESS"],
    ["COMPANY", "COMPANY"],
  ]);
  const parties = new Map();
  const partyFields = new Map();
  for (let index = 0; index < people.length; index += 1) {
    const person = people[index];
    const personKey = normalizedValue(person.value);
    const existing = person.replacement.match(/^\[PARTY_(\d{4})_NAME\]$/)?.[1];
    if (person.remembered && !existing) continue;
    const linkedId = existing || parties.get(personKey);
    const paragraphBreak = text.slice(person.end).search(/\n\s*\n/);
    const blockEnd =
      paragraphBreak === -1
        ? Number.POSITIVE_INFINITY
        : person.end + paragraphBreak;
    const end = Math.min(
      people[index + 1]?.start ?? Number.POSITIVE_INFINITY,
      blockEnd,
    );
    const related = ordered.filter((occurrence) => {
      if (
        occurrence.active === false ||
        occurrence.start <= person.end ||
        occurrence.start >= end ||
        !supportedFields.has(occurrence.type)
      )
        return false;
      const linkedParty = String(occurrence.replacement || "").match(
        /^\[PARTY_(\d{4})_/,
      );
      if (linkedParty) return linkedParty[1] === linkedId;
      return !occurrence.remembered;
    });
    if (!linkedId && !related.length) continue;
    const partyId = linkedId || String(++nextParty).padStart(4, "0");
    parties.set(personKey, partyId);
    person.replacement = `[PARTY_${partyId}_NAME]`;
    if (!partyFields.has(partyId)) {
      const counts = new Map();
      const tokens = new Map();
      for (const item of ledger) {
        const match = String(item.token || "").match(
          new RegExp(`^\\[PARTY_${partyId}_([A-Z][A-Z0-9_]*?)(?:_(\\d+))?\\]$`),
        );
        if (!match || !supportedFields.has(match[1])) continue;
        const [, field, sequence] = match;
        counts.set(field, Math.max(counts.get(field) || 0, Number(sequence || 1)));
        tokens.set(`${field}\0${normalizedValue(item.value)}`, item.token);
      }
      partyFields.set(partyId, { counts, tokens });
    }
    const { counts, tokens } = partyFields.get(partyId);
    for (const occurrence of related) {
      const field = supportedFields.get(occurrence.type);
      const key = `${field}\0${normalizedValue(occurrence.value)}`;
      if (!tokens.has(key)) {
        const count = (counts.get(field) || 0) + 1;
        counts.set(field, count);
        tokens.set(key, `[PARTY_${partyId}_${field}${count > 1 ? `_${count}` : ""}]`);
      }
      occurrence.replacement = tokens.get(key);
    }
  }
  for (const person of people) {
    const partyId = parties.get(normalizedValue(person.value));
    if (partyId && !person.remembered) person.replacement = `[PARTY_${partyId}_NAME]`;
  }
  return occurrences;
}

function supplementalFindings(text, detected, spans = [], profile = "strict") {
  const allowed = profiles[profile] || profiles.strict;
  const byType = new Map();
  for (const { start, end, type, confidence } of spans) {
    if (!allowed.has(type)) continue;
    const group = byType.get(type) || [];
    group.push({ start, end, confidence });
    byType.set(type, group);
  }
  const additions = [];
  for (const [type, group] of byType) {
    const original = detected.filter(item => item.type === type);
    const combined = [...group, ...original].sort((a, b) => a.start - b.start || b.end - a.end);
    const merged = [];
    for (const range of combined) {
      const last = merged.at(-1);
      if (last && range.start < last.end) {
        last.end = Math.max(last.end, range.end);
        last.confidence = Math.max(last.confidence, range.confidence);
      } else merged.push({ ...range });
    }
    for (const { start, end, confidence } of merged) {
      if (original.some(item => item.start === start && item.end === end)) continue;
      const value = text.slice(start, end);
      additions.push({ id: findingId(type, start, end, value), type, label: privacyTypes[type],
        start, end, confidence, value, active: true, source: "presidio" });
    }
  }
  // Broaden a name when matching recognizers found overlapping parts of the same entity.
  // A model guess must not replace a deterministic result of a different entity type.
  return [...detected.filter(item => !additions.some(span => span.type === item.type &&
    span.start <= item.start && span.end >= item.end)), ...additions];
}

export function scanSensitive(text, options = {}) {
  const detected = options.detect === false ? [] :
    supplementalFindings(text, detectSensitiveText(text, options), options.enhancedSpans, options.profile);
  const manual = manualCandidates(text, options.manualFindings);
  const hostnames = [...hostnameMatches(text, options.hostnameMasks)].map(match => ({
    id: findingId("HOSTNAME", match.index, match.index + match[0].length, match[0]),
    type: "HOSTNAME", label: privacyTypes.HOSTNAME, confidence: 1, value: match[0],
    start: match.index, end: match.index + match[0].length, active: true, source: "hostname-rule", required: true,
  })).sort((a, b) => b.value.length - a.value.length);
  const rules = literalRuleCandidates(text, options.rules);
  const exemptions = new Set((options.allowedValues || []).map(normalizedValue));
  const protectedRules = [...hostnames, ...rules.filter(item => item.required)];
  const remembered = ledgerCandidates(text, options.ledger);
  const templateOrManual = [...manual, ...rules.filter(item => !item.required)];
  // Preserve a whole structured mask when a required literal is inside it (for example, a private host in an email).
  const fullStructured = detected.filter(item => protectedRules.some(rule =>
    item.start <= rule.start && item.end >= rule.end && item.end - item.start > rule.end - rule.start));
  const prioritized = [
    ...fullStructured,
    ...remembered.filter(item => !exemptions.has(normalizedValue(item.value))).sort((a, b) => b.value.length - a.value.length),
    ...protectedRules,
    ...templateOrManual,
    ...detected,
    ...remembered.filter(item => exemptions.has(normalizedValue(item.value))),
    ...literalRuleCandidates(text, (options.allowedValues || []).map(value => ({ value, type: "CONFIDENTIAL", source: "ledger-exception" }))),
    ...(options.reuseDetectedNames ? detectedNameMentions(text, [...manual, ...detected]) : []),
  ];
  const accepted = [];
  for (const candidate of prioritized) {
    if (!accepted.some(other => candidate.start < other.end && candidate.end > other.start))
      accepted.push(candidate);
  }
  accepted.sort((a, b) => a.start - b.start);
  const overrides = new Map((options.overrides || []).map(item => [item.id, item]));
  const occurrences = applyPartyBundles(
    text,
    assignPlaceholders(
      accepted.map((finding) => {
        const override = overrides.get(finding.id);
        const required = finding.required || protectedRules.some(rule => finding.start < rule.end && finding.end > rule.start);
        if (required) return { ...finding, required: true };
        if (exemptions.has(normalizedValue(finding.value)) && !["manual-review", "ledger-rule"].includes(finding.source))
          return { ...finding, active: false, allowed: true };
        if (!override || (options.lockRemembered && finding.remembered)) return finding;
        const type = privacyTypes[override.type]
          ? override.type
          : finding.type;
        return {
          ...finding,
          active: override.active !== false,
          type,
          label: privacyTypes[type],
        };
      }),
      options.ledger,
    ),
    options.ledger,
  );
  let sanitized = text;
  for (const finding of [...occurrences].filter(({ active }) => active).sort((a, b) => b.start - a.start)) sanitized = `${sanitized.slice(0, finding.start)}${finding.replacement}${sanitized.slice(finding.end)}`;
  const grouped = new Map();
  for (const finding of occurrences.filter(({ active }) => active)) {
    const current = grouped.get(finding.type) || { type: finding.label, entityType: finding.type, count: 0, confidence: finding.confidence };
    current.count += 1;
    current.confidence = Math.max(current.confidence, finding.confidence);
    grouped.set(finding.type, current);
  }
  const riskScore = Math.min(100, Math.round(occurrences.filter(({ active }) => active).reduce((sum, finding) => sum + finding.confidence * 13, 0)));
  return {
    profile: options.profile || "strict",
    findings: [...grouped.values()],
    sanitized,
    occurrences,
    riskScore,
    replacements: occurrences
      .filter(({ active }) => active)
      .map((finding) => ({
        token: finding.replacement,
        value: finding.value,
        type: finding.type,
      })),
  };
}

export function mergePrivacyLedger(ledger = [], scan) {
  const entries = new Map();
  for (const item of ledger) {
    if (!item?.token || !item?.value || !privacyTypes[item.type]) continue;
    entries.set(`${item.type}\0${normalizedValue(item.value)}`, {
      type: item.type,
      value: item.value,
      token: item.token,
    });
  }
  for (const item of scan?.occurrences || []) {
    if (item.active === false) continue;
    entries.set(`${item.type}\0${normalizedValue(item.value)}`, {
      type: item.type,
      value: item.value,
      token: item.replacement,
    });
  }
  return [...entries.values()].sort((left, right) =>
    left.token.localeCompare(right.token),
  );
}

export function privacyLedgerContract(ledger = []) {
  return {
    occurrences: ledger.map((item) => ({
      active: true,
      type: item.type,
      value: item.value,
      replacement: item.token,
    })),
    replacements: ledger.map((item) => ({
      type: item.type,
      value: item.value,
      token: item.token,
    })),
  };
}

export function createOutboundPayload(scan) {
  return {
    text: scan.sanitized,
    placeholderContract: {
      instruction: "Bracketed values are protected entity placeholders. Preserve every placeholder exactly as written whenever its referenced value belongs in the response. Do not alter, expand, translate, infer, reconstruct, or reveal hidden values. Never invent new bracketed placeholders.",
      format: "[ENTITY_TYPE_0001] or linked [PARTY_0001_FIELD]",
      placeholders: [...new Set(scan.occurrences.filter(({ active }) => active).map(({ replacement }) => replacement))],
      validation: "The response will be validated before identities are restored locally.",
    },
    warning: "Automated detection may be incomplete. Human review is required before transmission.",
  };
}

export function validatePlaceholderContract(text, scan) {
  const expected = new Set(scan.occurrences.filter(({ active }) => active).map(({ replacement }) => replacement));
  const missing = [...expected].filter((token) => !text.includes(token));
  const unknown = [
    ...text.matchAll(
      /\[(?:[A-Za-z][A-Za-z0-9_]*[_-]\d{1,8}|PARTY[_-]\d{1,8}[_-][A-Za-z][A-Za-z0-9_]*(?:[_-]\d{1,4})?)\]/g,
    ),
  ]
    .map(([token]) => token)
    .filter((token) => !expected.has(token));
  return { valid: unknown.length === 0, missing, unknown };
}

export function normalizePlaceholderVariants(text, scan) {
  const canonical = new Map();
  const canonicalParty = new Map();
  for (const token of scan.occurrences
    .filter(({ active }) => active)
    .map(({ replacement }) => replacement)) {
    const partyMatch = token.match(
      /^\[PARTY_(\d{4})_([A-Z][A-Z0-9_]*?)(?:_(\d+))?\]$/,
    );
    if (partyMatch) {
      canonicalParty.set(
        `${Number(partyMatch[1])}:${partyMatch[2]}:${Number(partyMatch[3] || 1)}`,
        token,
      );
      continue;
    }
    const match = token.match(/^\[([A-Z][A-Z0-9_]*)_(\d{4})\]$/);
    if (match)
      canonical.set(`${match[1]}:${Number(match[2])}`, token);
  }
  const normalizedParties = text.replace(
    /\[PARTY[_-](\d{1,8})[_-]([A-Za-z][A-Za-z0-9_]*?)(?:[_-](\d{1,4}))?\]/gi,
    (token, number, field, fieldNumber) =>
      canonicalParty.get(
        `${Number(number)}:${field.toUpperCase()}:${Number(fieldNumber || 1)}`,
      ) || token,
  );
  return normalizedParties.replace(
    /\[([A-Za-z][A-Za-z0-9_]*)[_-](\d{1,8})\]/g,
    (token, type, number) =>
      canonical.get(`${type.toUpperCase()}:${Number(number)}`) || token,
  );
}

export function restoreProtectedText(text, scan) {
  const contract = validatePlaceholderContract(text, scan);
  if (!contract.valid) throw new Error("The external response changed protected placeholders. Nothing was restored.");
  const values = new Map(scan.replacements.map(({ token, value }) => [token, value]));
  return text.replace(
    /\[(?:[A-Z][A-Z0-9_]*_\d{4}|PARTY_\d{4}_[A-Z][A-Z0-9_]*(?:_\d+)?)\]/g,
    (token) => values.get(token) ?? token,
  );
}

export const privacyProfiles = Object.freeze(Object.keys(profiles));
