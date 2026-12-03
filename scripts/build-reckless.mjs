// Maintainer build. Normal installs use the verified, bundled WASM artifacts.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const work = resolve(process.env.RECKLESS_BUILD_DIR || join(root, "node_modules/.cache/reckless-build"));
const source = join(work, "source"), bindings = join(work, "bindings"), runtime = join(work, "runtime");
const bundled = join(root, "vendor/reckless");
const commit = "a6fa482c7d46fb81831573f10be396f20a5efdb5";
const sourceUrl = `https://codeload.github.com/codedeliveryservice/Reckless/tar.gz/${commit}`;
const sourceSha = "3a26c1275886a746089a369f1e12c16ff2c098a98c279f2f19e5262250c4506f";
const networkUrl = "https://github.com/codedeliveryservice/RecklessNetworks/releases/download/networks/v60-7f587dfb.nnue";
const networkSha = "7f587dfb1fe5d74d53909328afa6fd51650c8c7f45907602db7fbb1e52948c61";
const rust = "1.94.0", bindgenVersion = "0.2.123";
const sha = (data) => createHash("sha256").update(data).digest("hex");
const rustflags = ["-C", "target-feature=+simd128", `--remap-path-prefix=${source}=reckless`];
const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: rustflags.join("\x1f"), CARGO_TARGET_DIR: join(work, "target"), GIT_CEILING_DIRECTORIES: work };
delete env.RUSTFLAGS;
delete env.EVALFILE;
const vendorConfig = '[source.crates-io]\nreplace-with = "vendored-sources"\n[source.vendored-sources]\ndirectory = "vendor"\n';
function run(command, args, cwd = work, capture = false) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
  if (result.error) throw result.error;
  if (result.status) throw new Error(`${command} failed (${result.status})\n${result.stderr || ""}`);
  return result.stdout?.trim() || "";
}
async function download(url, destination, expected) {
  let bytes = await readFile(destination).catch(() => null);
  if (!bytes || sha(bytes) !== expected) {
    console.log(`Downloading ${url}`);
    const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(`Download failed: ${response.status} ${url}`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (sha(bytes) !== expected) throw new Error(`Checksum mismatch: ${url}`);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  }
}
async function fileRecord(directory, name) {
  const bytes = await readFile(join(directory, name));
  return { name, bytes: bytes.length, sha256: sha(bytes) };
}
for (const directory of [work, source, bindings, runtime, bundled]) await mkdir(directory, { recursive: true });
const cargo = process.env.CARGO || "cargo", bindgen = process.env.WASM_BINDGEN || "wasm-bindgen";
if (run(bindgen, ["--version"], work, true) !== `wasm-bindgen ${bindgenVersion}`)
  throw new Error(`Install wasm-bindgen-cli ${bindgenVersion}; it must match Cargo.lock.`);
run(cargo, [`+${rust}`, "--version"]);
await download(sourceUrl, join(work, "upstream.tar.gz"), sourceSha);
run("tar", ["-xzf", join(work, "upstream.tar.gz"), "--strip-components=1", "-C", source]);
await download(networkUrl, join(source, "networks/v60-7f587dfb.nnue"), networkSha);
// Build from the same vendored layout we distribute, with canonical source
// paths so the WASM doesn't embed the maintainer's local filesystem paths.
run(cargo, [`+${rust}`, "vendor", "--locked", join(source, "vendor")], source);
await writeFile(join(source, ".cargo/config.toml"), vendorConfig);
run(cargo, [`+${rust}`, "build", "--offline", "--locked", "--lib", "--target", "wasm32-unknown-unknown", "--release", "--no-default-features", "-j", "4"], source);
run(bindgen, [join(work, "target/wasm32-unknown-unknown/release/reckless.wasm"), "--target", "web", "--out-dir", bindings]);
await copyFile(join(bindings, "reckless.js"), join(runtime, "reckless-a6fa482c.js"));
const wasm = await readFile(join(bindings, "reckless_bg.wasm"));
const chunk = 20 * 1024 * 1024;
if (Math.ceil(wasm.length / chunk) !== 4) throw new Error("Update the worker's WASM part count for this new build.");
for (let i = 0; i * chunk < wasm.length; i++)
  await writeFile(join(runtime, `reckless-a6fa482c.wasm.part${i}`), wasm.subarray(i * chunk, (i + 1) * chunk));
await copyFile(join(source, "LICENSE"), join(runtime, "LICENSE-Reckless.txt"));

// Complete source, exact network, locked crate sources/licenses and a standalone
// offline build recipe travel with every distributed binary.
const sourcePackage = join(work, "corresponding-source");
await mkdir(sourcePackage, { recursive: true });
for (const name of ["src", "build", "Cargo.toml", "Cargo.lock", "LICENSE", "README.md", "networks", "vendor"])
  await cp(join(source, name), join(sourcePackage, name), { recursive: true });
await mkdir(join(sourcePackage, ".cargo"), { recursive: true });
await writeFile(join(sourcePackage, ".cargo/config.toml"), vendorConfig);
await copyFile(join(root, "public/reckless-worker.js"), join(sourcePackage, "reckless-worker.js"));
await copyFile(join(bundled, "build-wasm.sh"), join(sourcePackage, "build-wasm.sh"));
await copyFile(join(bundled, "README.md"), join(sourcePackage, "FREEBASE.md"));
for (const license of ["LICENSE-MIT", "LICENSE-APACHE"])
  await copyFile(join(sourcePackage, "vendor/wasm-bindgen", license), join(runtime, `${license}-wasm-bindgen.txt`));
const archives = ["reckless-browser.tar.gz", "reckless-corresponding-source.tar.gz"];
run("tar", ["-czf", join(bundled, archives[0]), "-C", runtime, ...await readdir(runtime)]);
run("tar", ["-czf", join(bundled, archives[1]), "-C", sourcePackage, "."]);
const manifest = {
  name: "Reckless 0.10.0-dev", commit, license: "AGPL-3.0", sourceUrl, sourceSha256: sourceSha,
  networkUrl, networkSha256: networkSha, rust, wasmBindgen: bindgenVersion,
  target: "wasm32-unknown-unknown", rustflags: rustflags.map((flag) => flag.replace(source, "<source>")), wasmSha256: sha(wasm),
  files: await Promise.all((await readdir(runtime)).sort().map((name) => fileRecord(runtime, name))),
  archives: await Promise.all(archives.map((name) => fileRecord(bundled, name))),
};
await writeFile(join(bundled, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
await import("./copy-reckless.mjs");
console.log("Built and installed Reckless WASM, licenses and matching source.");
