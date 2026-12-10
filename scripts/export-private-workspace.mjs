import { backup, DatabaseSync } from "node:sqlite";
import {
  access,
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  writeFile,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const sourceEnvironment = join(root, ".env");
const sourceData = join(root, "data");

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
}

async function hardenPrivateTree(path) {
  await chmod(path, 0o700);
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) await hardenPrivateTree(child);
    else await chmod(child, 0o600);
  }
}

if (!(await exists(sourceEnvironment)))
  throw new Error("The current project does not contain .env.");
if (!(await exists(join(sourceData, "workspace.sqlite"))))
  throw new Error("The current project does not contain data/workspace.sqlite.");

const destination = resolve(
  process.argv[2] ||
    join(root, "private-transfer", `Lean-Desk-Workspace-${timestamp()}`),
);
if (await exists(destination))
  throw new Error(`The export destination already exists: ${destination}`);
await mkdir(destination, { recursive: true, mode: 0o700 });

const database = new DatabaseSync(join(sourceData, "workspace.sqlite"));
const sourceIntegrity = database.prepare("PRAGMA integrity_check").get().integrity_check;
if (sourceIntegrity !== "ok") throw new Error(`Source database integrity check failed: ${sourceIntegrity}`);
const destinationData = join(destination, "data");
const destinationDatabase = join(destinationData, "workspace.sqlite");
await mkdir(destinationData, { recursive: true, mode: 0o700 });
await backup(database, destinationDatabase);
database.close();

await copyFile(sourceEnvironment, join(destination, ".env"));
await chmod(join(destination, ".env"), 0o600);
await cp(sourceData, destinationData, {
  recursive: true,
  filter: (path) =>
    !path.endsWith("workspace.sqlite") &&
    !path.endsWith("workspace.sqlite-shm") &&
    !path.endsWith("workspace.sqlite-wal"),
});
const exportedDatabase = new DatabaseSync(destinationDatabase, { readOnly: true });
const exportedIntegrity = exportedDatabase.prepare("PRAGMA integrity_check").get().integrity_check;
exportedDatabase.close();
if (exportedIntegrity !== "ok")
  throw new Error(`Exported database integrity check failed: ${exportedIntegrity}`);
await hardenPrivateTree(destinationData);
await writeFile(
  join(destination, "PRIVATE-TRANSFER.txt"),
  [
    "LEAN DESK PRIVATE WORKSPACE TRANSFER",
    "",
    "This folder contains live credentials, conversations, uploaded files, and the Document Shield privacy ledger key.",
    "Do not upload it to GitHub, cloud storage, email, or a shared drive.",
    "Transfer it directly to a trusted computer, import it from Lean Desk, and delete the transfer copy when finished.",
    "",
    `Created from: ${basename(root)}`,
    `Created at: ${new Date().toISOString()}`,
    "",
  ].join("\n"),
  { mode: 0o600 },
);

console.log(`Private workspace export created at:\n${destination}`);
console.log("Transfer it privately. Never add this folder to Git.");
