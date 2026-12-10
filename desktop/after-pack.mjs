import { execFileSync } from "node:child_process";
import { join } from "node:path";

export default async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const applicationPath = join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
  );
  execFileSync("xattr", ["-cr", applicationPath], { stdio: "inherit" });
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", applicationPath], {
    stdio: "inherit",
  });
}
