import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { bundledPythonPath, checkPrivacyDetector, detectWithPresidio } from "../privacy-detector.mjs";

async function macNativeLibraries(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await macNativeLibraries(path));
    if (entry.isFile() && /\.(so|dylib)$/.test(entry.name)) result.push(path);
  }
  return result;
}

export default async function afterPack(context) {
  const mac = context.electronPlatformName === "darwin";
  const windows = context.electronPlatformName === "win32";
  if (!mac && !windows) throw new Error("Only native macOS and Windows privacy bundles are supported.");
  const applicationPath = join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
  );
  const resources = mac ? join(applicationPath, "Contents", "Resources") : join(context.appOutDir, "resources");
  const runtime = join(resources, "privacy-runtime");
  const worker = join(resources, "app.asar.unpacked", "privacy-python", "worker.py");
  if (mac) {
    execFileSync("xattr", ["-cr", applicationPath], { stdio: "inherit" });
    // Python wheels live in Resources, where --deep does not reliably sign native extensions.
    const native = [bundledPythonPath(runtime), ...await macNativeLibraries(runtime)];
    for (let index = 0; index < native.length; index += 25)
      execFileSync("codesign", ["--force", "--sign", "-", ...native.slice(index, index + 25)], { stdio: "pipe" });
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", applicationPath], { stdio: "inherit" });
    execFileSync("codesign", ["--verify", "--deep", "--strict", applicationPath], { stdio: "inherit" });
  }
  const scanner = await checkPrivacyDetector(text => detectWithPresidio(text, { runtime, worker }));
  if (!scanner.ready) throw new Error("Packaged Presidio + spaCy scan failed; refusing to create installers.");
  console.log("Verified the installed resource layout: bundled Presidio + spaCy scan passed.");
}
