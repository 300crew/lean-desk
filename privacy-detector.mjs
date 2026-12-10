import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const packaged = basename(resolve(root)) === "app.asar" ||
  (basename(resolve(root)) === "app" && existsSync(join(root, "standalone-cli.json")));
const bundledRuntime = packaged ? join(dirname(resolve(root)), "privacy-runtime") : null;
const workerPath = join(root, "privacy-python", "worker.py")
  .replace(/([/\\])app\.asar(?=[/\\])/, "$1app.asar.unpacked");
const maxInput = 500_000;
const maxOutput = 2_000_000;
const models = new Set(["en_core_web_sm", "en_core_web_lg"]);
const types = new Set(["PERSON", "COMPANY", "EMAIL", "PHONE", "SSN", "PAYMENT_CARD",
  "BANK_ACCOUNT", "DRIVER_LICENSE", "PASSPORT", "IP_ADDRESS"]);
const defaultModel = "en_core_web_sm";
const setupMessage = packaged
  ? "The bundled Presidio + spaCy scanner is unavailable. Download a fresh Lean Desk package for this computer. Nothing was sent."
  : "The local Presidio + spaCy scanner is unavailable. Run npm run privacy:setup from the Lean Desk checkout or configure LEAN_DESK_PRIVACY_PYTHON, then try again. Nothing was sent.";

export class PrivacyDetectorError extends Error {
  constructor(message = setupMessage, status = 503) {
    super(message);
    this.status = status;
  }
}

export function bundledPythonPath(runtime, platform = process.platform) {
  return platform === "win32" ? join(runtime, "python.exe") : join(runtime, "bin", "python3.11");
}

function privacyPythonPath(runtime) {
  const explicit = process.env.LEAN_DESK_PRIVACY_PYTHON?.trim();
  const local = process.platform === "win32"
    ? join(root, ".venv-pii", "Scripts", "python.exe")
    : join(root, ".venv-pii", "bin", "python");
  const executable = runtime ? bundledPythonPath(runtime) : explicit || local;
  if (!isAbsolute(executable) || !existsSync(executable)) throw new PrivacyDetectorError();
  return executable;
}

function splitSurrogate(text, offset) {
  return offset > 0 && offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset]);
}

export function validateDetectorSpans(text, payload) {
  if (!Array.isArray(payload) || payload.length > 25_000) throw new PrivacyDetectorError();
  return payload.map(({ start, end, type, confidence } = {}) => {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end <= start || end > text.length ||
      splitSurrogate(text, start) || splitSurrogate(text, end) ||
      !types.has(type) || !Number.isFinite(confidence) || confidence < 0 || confidence > 1)
      throw new PrivacyDetectorError();
    return { start, end, type, confidence };
  });
}

let scanning = false;

export async function detectWithPresidio(text, { runtime = bundledRuntime, worker = workerPath } = {}) {
  if (text.length > maxInput)
    throw new PrivacyDetectorError("The input and chat history are too large for a complete local privacy scan. Start a new chat or share a smaller excerpt. Nothing was sent.", 422);
  const python = privacyPythonPath(runtime);
  const model = runtime ? defaultModel : process.env.LEAN_DESK_PRIVACY_MODEL?.trim() || defaultModel;
  if (!models.has(model)) throw new PrivacyDetectorError("Choose en_core_web_sm or en_core_web_lg for LEAN_DESK_PRIVACY_MODEL. Nothing was sent.");
  if (scanning) throw new PrivacyDetectorError("A local privacy scan is already running. Try again when it finishes. Nothing was sent.", 429);
  scanning = true;
  try {
    const output = await new Promise((resolve, reject) => {
      // Use an explicit executable, no shell, and pass document text via stdin only.
      // Do not inherit application credentials, proxy configuration, or Python paths.
      const env = Object.fromEntries(["SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE"]
        .flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]]));
      const child = spawn(python, ["-I", "-B", "-X", "utf8", worker, model], {
        env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal: AbortSignal.timeout(45_000),
      });
      let bytes = 0;
      const chunks = [];
      child.stdout.on("data", chunk => {
        bytes += chunk.length;
        if (bytes > maxOutput) {
          child.kill();
          return reject(new PrivacyDetectorError());
        }
        chunks.push(chunk);
      });
      child.stdin.on("error", () => reject(new PrivacyDetectorError()));
      child.on("error", () => reject(new PrivacyDetectorError()));
      child.on("close", code => code === 0
        ? resolve(Buffer.concat(chunks).toString("utf8"))
        : reject(new PrivacyDetectorError()));
      child.stdin.end(JSON.stringify({ text }));
    });
    return validateDetectorSpans(text, JSON.parse(output));
  } catch (error) {
    if (error instanceof PrivacyDetectorError) throw error;
    throw new PrivacyDetectorError();
  } finally {
    scanning = false;
  }
}

export async function checkPrivacyDetector(detect = detectWithPresidio) {
  const sample = "🛠️ Avery Quinn signed the inspection report for North River Analytics LLC. Email: avery.quinn@example.com.";
  try {
    const spans = await detect(sample);
    if (!spans.some(span => span.type === "PERSON" && sample.slice(span.start, span.end) === "Avery Quinn") ||
      !spans.some(span => span.type === "COMPANY" && sample.slice(span.start, span.end) === "North River Analytics LLC") ||
      !spans.some(span => span.type === "EMAIL" && sample.slice(span.start, span.end) === "avery.quinn@example.com"))
      throw new PrivacyDetectorError();
    return { ready: true, engine: "Presidio + spaCy",
      model: bundledRuntime ? defaultModel : process.env.LEAN_DESK_PRIVACY_MODEL?.trim() || defaultModel };
  } catch (error) {
    return { ready: false, engine: "Presidio + spaCy", detail: error instanceof PrivacyDetectorError ? error.message : setupMessage };
  }
}
