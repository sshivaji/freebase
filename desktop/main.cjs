const { app, BrowserWindow, net, protocol, shell } = require("electron");
const { isAbsolute, join, relative, resolve, sep } = require("node:path");
const { pathToFileURL } = require("node:url");

const appUrl = "freebase://app/";
const assets = join(__dirname, "dist");
const headless = app.commandLine.hasSwitch("headless");
const profile = app.commandLine.getSwitchValue("user-data-dir");

app.setName("Freebase");
if (profile) app.setPath("userData", resolve(profile));

protocol.registerSchemesAsPrivileged([{
  scheme: "freebase",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

function localUrl(url) {
  return url.protocol === "freebase:" && url.host === "app" && !url.username && !url.password;
}

async function serveAsset(request) {
  const url = new URL(request.url);
  if (!localUrl(url)) return new Response("Not found", { status: 404 });

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (!pathname.startsWith("/") || pathname.includes("\\") || pathname.includes("\0")) {
    return new Response("Bad request", { status: 400 });
  }

  const filename = resolve(assets, "." + (pathname.endsWith("/") ? pathname + "index.html" : pathname));
  const within = relative(assets, filename);
  if (within === ".." || within.startsWith(".." + sep) || isAbsolute(within)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    return await net.fetch(pathToFileURL(filename).href);
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

function openWebLink(url) {
  if (url.protocol === "https:" && !url.username && !url.password) {
    void shell.openExternal(url.href).catch(error => console.error("Unable to open link", error.message));
  }
}

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event, value) => {
    const url = new URL(value);
    if (localUrl(url)) return;
    event.preventDefault();
    openWebLink(url);
  });
  contents.setWindowOpenHandler(({ url: value }) => {
    const url = new URL(value);
    if (localUrl(url)) return { action: "allow" };
    openWebLink(url);
    return { action: "deny" };
  });
});

function openWindow() {
  const window = new BrowserWindow({
    title: "Freebase",
    width: 1440,
    height: 1000,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (!headless) window.once("ready-to-show", () => window.show());
  void window.loadURL(appUrl).catch(error => {
    console.error("Could not load Freebase. Run npm run desktop from the project folder.", error.message);
    app.exit(1);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return openWindow();
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    protocol.handle("freebase", serveAsset);
    if (headless) app.dock?.hide();
    openWindow();
    app.on("activate", () => {
      if (!BrowserWindow.getAllWindows().length) openWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" || headless) app.quit();
});
