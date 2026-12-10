import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = 1;

export function derivePrivacyLedgerKey(secret) {
  return createHash("sha256")
    .update(String(secret || ""), "utf8")
    .digest();
}

export function encryptPrivacyLedger(ledger, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(ledger || []), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return JSON.stringify({
    version: VERSION,
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  });
}

export function decryptPrivacyLedger(payload, key) {
  if (!payload) return [];
  const envelope = JSON.parse(payload);
  if (envelope.version !== VERSION) throw new Error("Unsupported privacy ledger");
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(envelope.iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
    decipher.final(),
  ]);
  const ledger = JSON.parse(plaintext.toString("utf8"));
  return Array.isArray(ledger) ? ledger : [];
}
