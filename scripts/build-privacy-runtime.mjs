import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { bundledPythonPath, checkPrivacyDetector, detectWithPresidio } from "../privacy-detector.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const desktopRuntime = join(root, ".privacy-runtime");
const pythonVersion = "3.11.15";
const uvVersion = "0.10.9"; // pins uv's vetted standalone CPython archives as well

export async function buildPrivacyRuntime(arch = process.arch, { runtime = desktopRuntime } = {}) {
  if (!["darwin", "win32"].includes(process.platform) || arch !== process.arch)
    throw new Error("Build the privacy runtime on a macOS or Windows host with native Node for the target architecture.");

  const staging = await mkdtemp(join(dirname(runtime), ".privacy-runtime-build-"));
  try {
    const env = { ...process.env, UV_CACHE_DIR: join(staging, "cache") };
    // Do not accept an alternate runtime mirror or registry from a developer's uv config.
    for (const name of Object.keys(env))
      if (name.startsWith("UV_") && name !== "UV_CACHE_DIR") delete env[name];
    const runUv = (args, stdio = "inherit") => execFileSync("uv", args, { cwd: root, env, stdio, encoding: "utf8", windowsHide: true });
    let version;
    try {
      version = runUv(["--version"], ["ignore", "pipe", "ignore"]).trim().split(/\s+/)[1];
    } catch {
      throw new Error(`uv ${uvVersion} is required on the build machine only. See docs/DESKTOP_DISTRIBUTION.md.`);
    }
    if (version !== uvVersion) throw new Error(`Expected uv ${uvVersion}, found ${version}.`);

    const downloads = join(staging, "python");
    runUv(["--no-config", "python", "install", pythonVersion, "--install-dir", downloads, "--no-bin"]);
    const folders = (await readdir(downloads, { withFileTypes: true })).filter(entry =>
      entry.isDirectory() && entry.name.startsWith(`cpython-${pythonVersion}-`));
    if (folders.length !== 1) throw new Error("Could not locate the single native Python runtime.");
    const installed = join(downloads, folders[0].name);
    const executable = bundledPythonPath(installed);
    if (!existsSync(executable)) throw new Error("The standalone Python archive has an unexpected layout.");
    const site = execFileSync(executable,
      ["-I", "-B", "-c", "import sysconfig; print(sysconfig.get_path('purelib'))"],
      { encoding: "utf8", windowsHide: true }).trim();
    const sitePath = isAbsolute(site) ? await realpath(site) : "";
    const siteRelative = sitePath ? relative(await realpath(installed), sitePath) : "";
    if (!isAbsolute(site) || !siteRelative || isAbsolute(siteRelative) ||
        siteRelative === ".." || siteRelative.startsWith(`..${sep}`))
      throw new Error("Refusing to install into a non-bundled Python location.");

    runUv(["--no-config", "pip", "install", "--python", executable, "--target", sitePath,
      "--link-mode", "copy", "--only-binary", ":all:",
      "--default-index", "https://pypi.org/simple", "--require-hashes", "-r",
      join(root, "privacy-python", "requirements.lock")]);

    // Test once after moving the runtime so a build-time absolute path cannot mask a failure.
    await rm(runtime, { recursive: true, force: true });
    await rename(installed, runtime);
    const result = await checkPrivacyDetector(text => detectWithPresidio(text, { runtime }));
    if (!result.ready) throw new Error("The relocated runtime did not pass the offline privacy scan.");
    console.log(`Verified standalone Python ${pythonVersion}, Presidio, spaCy, and the English model for ${process.platform}-${arch}.`);
  } catch (error) {
    await rm(runtime, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
