import { createServer as createPortProbe } from "node:net";
import {
  access,
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  rename,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { app, BrowserWindow, dialog, Menu, shell } from "electron";
import { loadEnvironmentFile } from "./env.mjs";

const APP_ID = "com.lean-desk.workspace";
const RELEASES_URL =
  "https://github.com/300crew/lean-desk/releases/latest";
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let mainWindow = null;
let baseUrl = null;

if (!hasSingleInstanceLock) app.quit();
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function hardenPrivateTree(path) {
  if (!(await exists(path))) return;
  await chmod(path, 0o700);
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) await hardenPrivateTree(child);
    else await chmod(child, 0o600);
  }
}

function safeTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function reserveLoopbackPort(preferredPort) {
  async function attempt(port) {
    return new Promise((resolve, reject) => {
      const probe = createPortProbe();
      probe.once("error", reject);
      probe.listen(port, "127.0.0.1", () => {
        const { port: selectedPort } = probe.address();
        probe.close((error) =>
          error ? reject(error) : resolve(selectedPort),
        );
      });
    });
  }
  try {
    return await attempt(preferredPort);
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    return attempt(0);
  }
}

async function waitForServer(url) {
  let lastError;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${url}/api/health`, {
        signal: AbortSignal.timeout(750),
      });
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw lastError || new Error("The local Lean Desk server did not start.");
}

function privatePaths() {
  const dataDirectoryArgument = process.argv
    .find((value) => value.startsWith("--lean-desk-data-dir="))
    ?.slice("--lean-desk-data-dir=".length);
  const root = dataDirectoryArgument
    ? resolve(dataDirectoryArgument)
    : process.env.LEAN_DESK_APP_DATA_DIR
      ? resolve(process.env.LEAN_DESK_APP_DATA_DIR)
      : app.getPath("userData");
  return {
    root,
    data: join(root, "workspace-data"),
    environment: join(root, "lean-desk.env"),
    template: join(root, "lean-desk.env.example"),
  };
}

async function ensureEnvironmentTemplate(paths) {
  if (await exists(paths.template)) return;
  const packagedTemplate = join(process.resourcesPath, "lean-desk.env.example");
  const developmentTemplate = join(app.getAppPath(), ".env.example");
  const source = app.isPackaged ? packagedTemplate : developmentTemplate;
  if (await exists(source)) await copyFile(source, paths.template);
  else
    await writeFile(
      paths.template,
      "# Lean Desk private configuration\nLM_STUDIO_CLOUDFLARE_URL=\n",
      { mode: 0o600 },
    );
  await chmod(paths.template, 0o600);
}

async function importWorkspace(paths, parentWindow = null) {
  const selection = await dialog.showOpenDialog(parentWindow, {
    title: "Import an existing Lean Desk workspace",
    message:
      "Choose the private transfer folder containing .env and the data folder.",
    properties: ["openDirectory"],
  });
  if (selection.canceled || !selection.filePaths[0]) return false;
  const sourceRoot = selection.filePaths[0];
  const environmentCandidates = [
    join(sourceRoot, ".env"),
    join(sourceRoot, "lean-desk.env"),
  ];
  const dataCandidates = [
    join(sourceRoot, "data"),
    join(sourceRoot, "workspace-data"),
  ];
  const sourceEnvironment = (
    await Promise.all(
      environmentCandidates.map(async (path) => ((await exists(path)) ? path : null)),
    )
  ).find(Boolean);
  const sourceData = (
    await Promise.all(
      dataCandidates.map(async (path) => ((await exists(path)) ? path : null)),
    )
  ).find(Boolean);
  if (!sourceEnvironment && !sourceData) {
    await dialog.showMessageBox(parentWindow, {
      type: "warning",
      title: "No Lean Desk workspace found",
      message: "That folder does not contain .env, lean-desk.env, data, or workspace-data.",
    });
    return false;
  }
  if ((await exists(paths.data)) || (await exists(paths.environment))) {
    const confirmation = await dialog.showMessageBox(parentWindow, {
      type: "warning",
      title: "Replace this local workspace?",
      message:
        "Lean Desk will preserve the current local workspace as a timestamped backup, then import the selected workspace.",
      buttons: ["Cancel", "Import and restart"],
      defaultId: 0,
      cancelId: 0,
    });
    if (confirmation.response !== 1) return false;
  }
  if (await exists(paths.data))
    await rename(paths.data, `${paths.data}.backup-${safeTimestamp()}`);
  if (await exists(paths.environment))
    await rename(
      paths.environment,
      `${paths.environment}.backup-${safeTimestamp()}`,
    );
  if (sourceData) await cp(sourceData, paths.data, { recursive: true });
  else await mkdir(paths.data, { recursive: true, mode: 0o700 });
  await hardenPrivateTree(paths.data);
  if (sourceEnvironment) {
    await copyFile(sourceEnvironment, paths.environment);
    await chmod(paths.environment, 0o600);
  }
  await dialog.showMessageBox(parentWindow, {
    type: "info",
    title: "Workspace imported",
    message: "Lean Desk will restart with the imported private workspace.",
  });
  app.relaunch();
  app.exit(0);
  return true;
}

async function configureRuntime(paths) {
  await mkdir(paths.root, { recursive: true, mode: 0o700 });
  await ensureEnvironmentTemplate(paths);
  if (app.isPackaged) {
    await mkdir(paths.data, { recursive: true, mode: 0o700 });
    await loadEnvironmentFile(paths.environment);
    process.env.LEAN_DESK_DATA_DIR = paths.data;
  } else {
    await loadEnvironmentFile(join(app.getAppPath(), ".env"));
    process.env.LEAN_DESK_DATA_DIR ||= join(app.getAppPath(), "data");
  }
  process.env.PORT = String(
    await reserveLoopbackPort(Number(process.env.PORT || 4196)),
  );
  process.env.LEAN_DESK_APP_VERSION = app.getVersion();
  process.env.LEAN_DESK_PACKAGED = String(app.isPackaged);
}

async function openLatestInstaller() {
  const choice = await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: "Update Lean Desk",
    message: `Lean Desk ${app.getVersion()}`,
    detail:
      "Download the newest installer and replace the application. Your private conversations, files, credentials, and model-behavior settings stay in this computer's application-data folder. Automatic installation requires a future signed and notarized release.",
    buttons: ["Open latest release", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  });
  if (choice.response === 0) await shell.openExternal(RELEASES_URL);
}

function buildApplicationMenu(paths) {
  const template = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Workspace",
      submenu: [
        {
          label: "Open in default browser",
          click: () => baseUrl && shell.openExternal(baseUrl),
        },
        {
          label: "Open private data folder",
          click: () => shell.openPath(paths.root),
        },
        {
          label: "Import existing workspace…",
          click: () => importWorkspace(paths, mainWindow),
        },
        {
          label: "Get latest version…",
          click: () => openLatestInstaller(),
        },
        { type: "separator" },
        { role: "reload" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 900,
    minHeight: 650,
    show: false,
    backgroundColor: "#f6f2e8",
    title: "Lean Desk — Private Workspace",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.session.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false),
  );
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(baseUrl)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  window.loadURL(baseUrl);
  return window;
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

async function startApplication() {
  app.setAppLogsPath();
  const paths = privatePaths();
  await configureRuntime(paths);
  await import("../server.mjs");
  baseUrl = `http://127.0.0.1:${process.env.PORT}`;
  await waitForServer(baseUrl);
  buildApplicationMenu(paths);
  mainWindow = createMainWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) mainWindow = createMainWindow();
  });
}

async function reportStartupError(error) {
  const logPath = join(app.getPath("logs"), "startup-error.txt");
  await writeFile(logPath, error?.stack || String(error), { mode: 0o600 }).catch(
    () => {},
  );
  dialog.showErrorBox(
    "Lean Desk could not start",
    `${error?.message || error}\n\nDiagnostic log: ${logPath}`,
  );
  app.quit();
}

if (hasSingleInstanceLock) {
  app.whenReady().then(startApplication).catch(reportStartupError);
}

app.on("window-all-closed", () => app.quit());
