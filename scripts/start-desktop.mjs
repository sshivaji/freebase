import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error("The Freebase desktop app requires Node.js 22.12 or newer.");
  process.exit(1);
}

function npm(...args) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: fileURLToPath(root),
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const desktopManifest = JSON.parse(readFileSync(new URL("desktop/package.json", root), "utf8"));
const installedManifest = new URL("desktop/node_modules/electron/package.json", root);
let installedVersion;
try {
  installedVersion = JSON.parse(readFileSync(installedManifest, "utf8")).version;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

if (installedVersion !== desktopManifest.devDependencies.electron) npm("--prefix", "desktop", "ci");
npm("run", "build", "--", "--base", "/", "--outDir", "desktop/dist");
npm("--prefix", "desktop", "start", "--", ...process.argv.slice(2));
