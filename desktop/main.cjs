const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  shell,
  nativeImage,
  session,
} = require("electron");
const { fork } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const root = app.isPackaged
  ? join(process.resourcesPath, "engine")
  : process.env.SOULSTAGE_DEV_ENGINE;
const token = () => randomBytes(32).toString("hex");
const children = new Set();
let win,
  tray,
  quitting = false;
app.setName("SoulStage");
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", reveal);
  app.on("activate", reveal);
  app.on("before-quit", () => {
    quitting = true;
    for (const child of children) child.kill();
  });
  app
    .whenReady()
    .then(start)
    .catch((e) => stop(e.message));
}
function reveal() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function stop(error) {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox("SoulStage", error);
  app.quit();
}
function launch(service, env) {
  return new Promise((resolve, reject) => {
    const child = fork(join(root, "workbench", service, "server.mjs"), [], {
      cwd: app.getPath("userData"),
      execArgv: [],
      windowsHide: true,
      env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: "1" },
    });
    children.add(child);
    const timer = setTimeout(
      () => reject(Error(service + " 启动超时。")),
      60000,
    );
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(timer);
      children.delete(child);
      if (!quitting) stop(service + " 已退出，请重新打开工作台。");
    });
    child.once("message", ({ port }) => {
      clearTimeout(timer);
      resolve("http://127.0.0.1:" + port);
    });
  });
}
async function start() {
  const home = app.getPath("userData");
  if (process.platform === "win32")
    app.setAppUserModelId("io.github.aquarids.soulstage");
  const dir = join(home, "tmp");
  for (const path of ["tmp", "data", "checkpoint", "runtimes"])
    mkdirSync(join(home, path), { recursive: true });
  const env = {
    TMPDIR: dir,
    TEMP: dir,
    TMP: dir,
    SOULSTAGE_RUNTIME_DIR: join(home, "runtimes"),
  };
  const workerKey = token(),
    key = token();
  const worker = await launch("avatar-worker", {
    ...env,
    SOULSTAGE_WORKER_KEY: workerKey,
  });
  const origin = await launch("backend", {
    ...env,
    SOULSTAGE_CHECKPOINT_DIR: join(home, "checkpoint"),
    SOULSTAGE_DIST: join(root, "dist"),
    SOULSTAGE_DESKTOP_KEY: key,
    AVATAR_WORKER: worker + "/" + workerKey,
  });
  const local = (url) => url.startsWith(origin + "/");
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders(
    { urls: ["http://127.0.0.1/*"] },
    (request, done) => {
      const headers = request.requestHeaders;
      if (local(request.url)) headers["X-SoulStage-Key"] = key;
      done({ requestHeaders: headers });
    },
  );
  ses.setPermissionRequestHandler((_, permission, callback, details) => {
    callback(
      permission === "media" &&
        local(details.requestingUrl) &&
        !details.mediaTypes?.includes("video"),
    );
  });
  const icon = nativeImage.createFromPath(
    join(root, "dist", "soulstage-64.png"),
  );
  win = new BrowserWindow({
    title: "SoulStage",
    show: false,
    icon,
    width: 1360,
    height: 860,
    minWidth: 840,
    minHeight: 580,
    backgroundColor: "#101226",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!local(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (local(url)) win.loadURL(url);
    else if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });
  const size = process.platform === "darwin" ? 18 : 24;
  tray = new Tray(icon.resize({ width: size, height: size }));
  tray.setToolTip("SoulStage · 后台运行中");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开工作台", click: reveal },
      { label: "打开数据目录", click: () => shell.openPath(home) },
      { type: "separator" },
      { label: "退出 SoulStage", click: () => app.quit() },
    ]),
  );
  if (process.platform !== "darwin") tray.on("click", reveal);
  await win.loadURL(origin + "/");
  reveal();
}
