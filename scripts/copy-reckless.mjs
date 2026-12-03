import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const bundled = new URL("../vendor/reckless/", import.meta.url);
const output = new URL("../public/engines/reckless/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", bundled), "utf8"));
const matches = async (base, file) => {
  const data = await readFile(new URL(file.name, base)).catch(() => null);
  return data?.length === file.bytes && createHash("sha256").update(data).digest("hex") === file.sha256;
};
await mkdir(output, { recursive: true });
for (const archive of manifest.archives) {
  if (!await matches(bundled, archive)) throw new Error(`Reckless bundle checksum mismatch: ${archive.name}`);
}
if (!(await Promise.all(manifest.files.map((file) => matches(output, file)))).every(Boolean)) {
  const result = spawnSync("tar", ["-xzf", fileURLToPath(new URL("reckless-browser.tar.gz", bundled)), "-C", fileURLToPath(output)], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status) throw new Error("Unable to unpack Reckless browser assets");
}
for (const file of manifest.files)
  if (!await matches(output, file)) throw new Error(`Reckless asset checksum mismatch: ${file.name}`);
const source = manifest.archives.find((file) => file.name === "reckless-corresponding-source.tar.gz");
if (!await matches(output, source)) await copyFile(new URL(source.name, bundled), new URL(source.name, output));
await writeFile(new URL("provenance.json", output), JSON.stringify(manifest, null, 2) + "\n");
