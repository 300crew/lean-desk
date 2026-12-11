import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPrivacyRuntime } from "./build-privacy-runtime.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a numeric Lean Desk release version.");
const windows = process.platform === "win32";
const nodeVersion = "24.24.0";
// SHA-256 values from the Node.js release team's published v24.24.0 SHASUMS.
const downloads = {
  "darwin-arm64": ["darwin-arm64.tar.gz", "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"],
  "darwin-x64": ["darwin-x64.tar.gz", "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"],
  "win32-x64": ["win-x64.zip", "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"],
};
const target = downloads[`${process.platform}-${process.arch}`];
if (!target) throw new Error("Build on Apple Silicon Mac, Intel Mac, or Windows x64 using native Node.");
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run this build through npm run build:cli.");
const tar = windows ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "/usr/bin/tar";
const launcher = windows ? "lean-desk.cmd" : "lean-desk";
const nodeFile = windows ? "node.exe" : "node";
const bundleName = `Lean-Desk-CLI-${version}-${windows ? "windows" : "macos"}-${process.arch}`;
const archiveName = `${bundleName}.${windows ? "zip" : "tar.gz"}`;
const staging = await mkdtemp(join(tmpdir(), "ld-cli-"));
const bundle = join(staging, bundleName);
const app = join(bundle, "app");
const runtime = join(bundle, "runtime");
const privacyRuntime = join(bundle, "privacy-runtime");
const sourceFiles = [
  "cli.mjs", "attachments.mjs", "behavior.mjs", "connections.mjs", "desktop/env.mjs", "firecrawl.mjs",
  "frontier-providers.mjs", "hostname-masks.mjs", "jina.mjs", "masking-templates.mjs", "memory.mjs",
  "privacy-detector.mjs", "privacy-ledger.mjs", "privacy.mjs", "privacy-python/worker.py",
  "serper.mjs", "server.mjs", "package.json", "package-lock.json",
];

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: "inherit", windowsHide: true, ...options });
}

async function stageNode() {
  const [suffix, expected] = target;
  const file = `node-v${nodeVersion}-${suffix}`;
  const top = file.replace(/\.(?:tar\.gz|zip)$/, "");
  const response = await fetch(`https://nodejs.org/dist/v${nodeVersion}/${file}`, {
    redirect: "error", signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Node.js download failed (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, "Node.js archive checksum mismatch");
  const archive = join(staging, file);
  await writeFile(archive, bytes);
  const binary = windows ? `${top}/node.exe` : `${top}/bin/node`;
  run(tar, ["-xf", archive, "-C", staging, binary, `${top}/LICENSE`]);
  await mkdir(runtime, { recursive: true });
  await copyFile(join(staging, binary), join(runtime, nodeFile));
  await copyFile(join(staging, top, "LICENSE"), join(runtime, "NODE-LICENSE"));
  if (!windows) await chmod(join(runtime, nodeFile), 0o755);
  const output = run(join(runtime, nodeFile), ["-p", "process.version + ' ' + process.arch"],
    { stdio: "pipe", encoding: "utf8" }).trim();
  assert.equal(output, `v${nodeVersion} ${process.arch}`);
}

async function stageApp() {
  for (const file of sourceFiles) {
    const to = join(app, file);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(join(root, file), to);
  }
  run(process.execPath, [npm, "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund",
    "--registry=https://registry.npmjs.org"], { cwd: app });
  assert.ok(!existsSync(join(app, "node_modules", "electron")), "The CLI must not pull in Electron");
  await writeFile(join(app, "standalone-cli.json"), JSON.stringify({ version, nodeVersion }));
  const content = windows
    ? '@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0app\\cli.mjs" %*\r\nexit /b %errorlevel%\r\n'
    : '#!/bin/sh\nset -eu\nhere=$(CDPATH= cd -P -- "$(/usr/bin/dirname -- "$0")" && pwd)\nexec "$here/runtime/node" "$here/app/cli.mjs" "$@"\n';
  await writeFile(join(bundle, launcher), content, { mode: 0o755 });
  await copyFile(join(root, "docs", "CLI_DISTRIBUTION.md"), join(bundle, "START-HERE.md"));
  await copyFile(join(root, "examples", "fictional-contract.txt"), join(bundle, "fictional-contract.txt"));
}

async function testArchive(archive) {
  // Test the final deliverable from a different path and with no external runtime or provider key.
  const moved = join(staging, "relocated archive");
  await mkdir(moved);
  run(tar, ["-xf", archive, "-C", moved]);
  const extracted = join(moved, bundleName);
  const launch = join(extracted, launcher);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile)$/i.test(key)));
  Object.assign(env, {
    PATH: "",
    LEAN_DESK_PRIVACY_PYTHON: join(moved, "missing-python"),
    LEAN_DESK_PRIVACY_MODEL: "en_core_web_lg",
  });
  const invoke = (args, input = "") => {
    const baseArgs = ["--data-dir", join(moved, "throwaway profile"), ...args];
    const launchArgs = windows ? [
      "/d", "/s", "/c", `"${[launch, ...baseArgs].map(value => `"${value}"`).join(" ")}"`,
    ] : baseArgs;
    return run(windows ? join(env.SystemRoot || env.SYSTEMROOT || "C:\\Windows", "System32", "cmd.exe") : launch,
      launchArgs, { env, cwd: moved, input, stdio: "pipe", encoding: "utf8", timeout: 65_000, windowsVerbatimArguments: windows });
  };
  assert.match(invoke(["--help"]), /Lean Desk CLI/);
  const ready = JSON.parse(invoke(["privacy-check"]));
  assert.deepEqual(ready, { ready: true, engine: "Presidio + spaCy", model: "en_core_web_sm" });
  const fictional = "Avery Quinn signed the inspection report for North River Analytics LLC.";
  const masked = invoke(["scan"], fictional);
  assert.match(masked, /\[(?:PERSON_0001|PARTY_0001_NAME)\] signed the inspection report/);
  assert.doesNotMatch(masked, /Avery Quinn|North River Analytics/);
  const document = join(moved, "fictional contract.txt");
  const contract = await readFile(join(extracted, "fictional-contract.txt"), "utf8");
  // Exercise a Windows-style text file on every host, independent of Git's checkout settings.
  await writeFile(document, contract.replace(/\r?\n/g, "\r\n"));
  const preview = invoke(["chat", "--preview", "--file", document]);
  assert.match(preview, /MODEL INPUT/);
  assert.match(preview, /\[(?:PERSON_\d+|PARTY_\d+_NAME)\] signed the inspection report/);
  assert.match(preview, /ten days after written notice to cure defects/);
  assert.doesNotMatch(preview, /Avery Quinn|Olivia Mercer|North River Analytics|olivia\.mercer@example\.test/);
  await rename(join(extracted, "privacy-runtime"), join(extracted, "privacy-runtime-disabled"));
  assert.throws(() => invoke(["chat", "--preview", "--file", document]), error =>
    error.status === 1 && /bundled Presidio \+ spaCy scanner is unavailable[\s\S]*Nothing was sent/.test(error.stderr)
      && !error.stdout.includes("MODEL INPUT"));
  console.log("Extracted archive verified: help, bundled scanner, stdin masking, file-based frontier preview, and fail-closed behavior. No provider calls.");
}

try {
  await stageNode();
  await stageApp();
  await buildPrivacyRuntime(process.arch, { runtime: privacyRuntime });
  const archive = join(staging, archiveName);
  run(tar, [windows ? "-acf" : "-czf", archive, "-C", staging, bundleName]);
  await testArchive(archive);
  const release = join(root, "release", "cli");
  await mkdir(release, { recursive: true });
  await copyFile(archive, join(release, archiveName));
  console.log(`Ready: ${join(release, archiveName)}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
