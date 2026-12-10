import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ignoredDirectories = new Set([
  ".git",
  ".venv-pii",
  ".privacy-runtime",
  "data",
  "node_modules",
  "private-transfer",
  "release",
]);
const ignoredFiles = new Set([".env", ".DS_Store"]);

async function workingFiles(directory = root) {
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && (ignoredDirectories.has(entry.name) || entry.name.startsWith(".privacy-runtime-build-"))) continue;
    if (!entry.isDirectory() && ignoredFiles.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) output.push(...(await workingFiles(path)));
    else output.push(relative(root, path));
  }
  return output;
}

function trackedFiles() {
  try {
    return execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\0")
      .filter(Boolean);
  } catch {
    return null;
  }
}

const files = trackedFiles() || (await workingFiles());
const forbidden = files.filter(
  (path) =>
    /(^|\/)(?:\.env(?:\..+)?|lean-desk\.env)$/.test(path) && path !== ".env.example" ||
    path.includes("workspace-data/") ||
    path.startsWith("data/") ||
    path.startsWith("private-transfer/") ||
    path.startsWith("release/") ||
    path.startsWith(".privacy-runtime/") ||
    path.startsWith(".privacy-runtime-build-") ||
    path.startsWith(".venv-pii/") ||
    path.endsWith(".sqlite") ||
    path.endsWith(".sqlite-shm") ||
    path.endsWith(".sqlite-wal") ||
    path.endsWith(".dmg") ||
    path.endsWith(".exe") ||
    path.endsWith(".privacy-ledger-key"),
);
if (forbidden.length)
  throw new Error(
    `Private or generated files must not be committed:\n${forbidden.join("\n")}`,
  );

const configurationFiles = files.filter((path) =>
  path === ".env.example" || [".env", ".json", ".yaml", ".yml"].includes(extname(path)),
);
const secretAssignment =
  /^[ \t]*(?:OPENAI|CLAUDE|GEMINI|XAI|PERPLEXITY|DEEPSEEK|SERPER|FIRECRAWL|JINA|LM_STUDIO|OLLAMA)_API_KEY[ \t]*[=:][ \t]*["']?([^\s"',}][^\r\n"',}]*)/gim;
const clientSecretAssignment =
  /^[ \t]*(?:LMSTUDIO_ACCESS_CLIENT_ID|LMSTUDIO_ACCESS_CLIENT_SECRET|PRIVACY_LEDGER_KEY)[ \t]*[=:][ \t]*["']?([^\s"',}][^\r\n"',}]*)/gim;
const exposed = [];
for (const path of configurationFiles) {
  const content = await readFile(join(root, path), "utf8");
  if (secretAssignment.test(content) || clientSecretAssignment.test(content))
    exposed.push(path);
  secretAssignment.lastIndex = 0;
  clientSecretAssignment.lastIndex = 0;
}
if (exposed.length)
  throw new Error(`Possible live secrets found in tracked configuration: ${exposed.join(", ")}`);

const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const packagedFiles = JSON.stringify(packageJson.build?.files || []);
const extraResources = JSON.stringify(packageJson.build?.extraResources || []);
if (/data\/|\.env(?:"|\*)/.test(packagedFiles) || /"\.env"/.test(extraResources))
  throw new Error("The desktop package configuration may include private runtime data.");

console.log(`Repository safety check passed for ${files.length} source files.`);
