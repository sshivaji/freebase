import { mkdir, copyFile, writeFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
await mkdir(new URL("public/licenses/", root), { recursive: true });
const packages = ["react", "react-dom", "scheduler", "chess.js", "chessground"];
for (const name of packages)
  await copyFile(new URL(`node_modules/${name}/LICENSE`, root), new URL(`public/licenses/${name}.txt`, root));
await copyFile(new URL("node_modules/@zip.js/zip.js/LICENSE", root), new URL("public/licenses/zip.js.txt", root));
await copyFile(new URL("node_modules/un7z-opfs/License.txt", root), new URL("public/licenses/un7z-opfs.txt", root));
await copyFile(new URL("LICENSE", root), new URL("public/licenses/freebase.txt", root));
await copyFile(new URL("THIRD_PARTY.md", root), new URL("public/licenses/THIRD_PARTY.md", root));
await writeFile(new URL("public/licenses/index.html", root), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Freebase licenses</title>
<style>body{font:16px/1.6 system-ui;max-width:800px;margin:40px auto;padding:0 20px}</style><h1>Freebase licenses</h1>
<p><a href="freebase.txt">Freebase: GPL-3.0-or-later</a> · <a href="THIRD_PARTY.md">Third-party sources and notices</a></p>
<ul>${[...packages, "zip.js", "un7z-opfs", "staunton", "simple-icons"].map((name) => `<li><a href="${name}.txt">${name}</a></li>`).join("")}</ul>
<p>Each engine's Settings → Engine source link provides its source and license. Database converters, chess_db and Scoutfish source are included in the Freebase source repository. <a href="../scid/source.tar.gz">SCID decoder source and license</a>.</p></html>`);
