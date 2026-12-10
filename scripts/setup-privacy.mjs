import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPrivacyDetector } from "../privacy-detector.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const model = process.argv[2] || "en_core_web_sm";
if (process.argv.length > 3 || !["en_core_web_sm", "en_core_web_lg"].includes(model)) {
  console.error("Usage: npm run privacy:setup -- [en_core_web_sm|en_core_web_lg]");
  process.exit(1);
}

const envDir = join(root, ".venv-pii");
const windows = process.platform === "win32";
const python = windows ? join(envDir, "Scripts", "python.exe") : join(envDir, "bin", "python");
function run(executable, args) {
  const result = spawnSync(executable, args, { cwd: root, stdio: "inherit", windowsHide: true });
  if (result.error?.code === "ENOENT")
    throw new Error("Install Python 3.11 and make it available in your terminal first.");
  if (result.status !== 0) throw new Error("Privacy setup stopped. Review the install error above and retry.");
}
try {
  if (!existsSync(python)) run(windows ? "py" : "python3.11",
    [...(windows ? ["-3.11"] : []), "-m", "venv", envDir]);
  run(python, ["-m", "pip", "--isolated", "--disable-pip-version-check", "install",
    "--index-url", "https://pypi.org/simple", "--only-binary=:all:", "--require-hashes",
    "-r", join(root, "privacy-python", "requirements.lock")]);
  if (model === "en_core_web_lg") run(python, ["-m", "spacy", "download", model]);
  process.env.LEAN_DESK_PRIVACY_PYTHON = python;
  process.env.LEAN_DESK_PRIVACY_MODEL = model;
  const result = await checkPrivacyDetector();
  if (!result.ready) throw new Error(result.detail);
  console.log(`Local privacy detector verified: ${result.engine} · ${model}`);
  if (model === "en_core_web_lg")
    console.log("Set LEAN_DESK_PRIVACY_MODEL=en_core_web_lg in your private environment to select it.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
