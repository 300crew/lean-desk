import { spawn } from "node:child_process";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPrivacyRuntime } from "./build-privacy-runtime.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const [mode = "dir", arch] = process.argv.slice(2);
const supportedModes = new Set(["dir", "mac", "win", "win-installer"]);
const supportedArchitectures = new Set([undefined, "arm64", "x64"]);

if (!supportedModes.has(mode) || !supportedArchitectures.has(arch))
  throw new Error("Usage: node scripts/build-desktop.mjs <dir|mac|win|win-installer> [arm64|x64]");
if (mode === "mac" && process.platform !== "darwin")
  throw new Error("macOS installers must be built on macOS.");
if (mode.startsWith("win") && process.platform !== "win32")
  throw new Error("Windows installers must be built on Windows.");

const label = `${mode}-${arch || process.arch}`;
const output = join(tmpdir(), "lean-desk-desktop-build", label);
const release = join(root, "release");
const builderCli = join(root, "node_modules", "electron-builder", "cli.js");
const targetArguments =
  mode === "dir"
    ? ["--dir"]
    : mode === "mac"
      ? ["--mac", "dmg", "zip"]
      : mode === "win-installer" ? ["--win", "nsis"] : ["--win", "nsis", "portable"];
if (arch) targetArguments.push(`--${arch}`);

await buildPrivacyRuntime(arch);
await rm(output, { force: true, recursive: true });
await mkdir(output, { mode: 0o700, recursive: true });

const exitCode = await new Promise((resolve, reject) => {
  const child = spawn(
    process.execPath,
    [
      builderCli,
      ...targetArguments,
      "--publish",
      "never",
      `--config.directories.output=${output}`,
    ],
    { cwd: root, env: process.env, stdio: "inherit" },
  );
  child.once("error", reject);
  child.once("exit", (code) => resolve(code ?? 1));
});
if (exitCode !== 0) process.exit(exitCode);

if (mode === "dir") {
  console.log(`Unpacked desktop application created at:\n${output}`);
  process.exit(0);
}

await mkdir(release, { recursive: true });
const artifactExtensions = mode === "mac" ? new Set([".dmg", ".zip"]) : new Set([".exe"]);
const artifacts = (await readdir(output, { withFileTypes: true })).filter(
  (entry) => entry.isFile() && artifactExtensions.has(extname(entry.name)),
);
if (!artifacts.length) throw new Error(`No desktop artifacts were created in ${output}`);
for (const artifact of artifacts)
  await cp(join(output, artifact.name), join(release, artifact.name));

console.log("Desktop artifacts copied to:");
for (const artifact of artifacts) console.log(join(release, artifact.name));
