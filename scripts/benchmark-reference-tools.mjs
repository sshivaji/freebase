// Fresh builds with the original installed chess_db / Scoutfish executables.
// Unlike benchmark-bulk-native.mjs, this does NOT benchmark Freebase's adapter.
// The original PGN and all its sidecar indexes remain untouched.
import { constants } from "node:fs";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const [input, parser, scoutfish] = process.argv.slice(2);
if (!input || !parser || !scoutfish)
  throw new Error(
    "Usage: node scripts/benchmark-reference-tools.mjs file.pgn /path/to/parser /path/to/scoutfish",
  );
const directory = await mkdtemp(
  path.join(tmpdir(), "freebase-reference-tools-"),
);
const report = {
  input: path.resolve(input),
  bytes: (await stat(input)).size,
  note: "Fresh sequential index builds. File copy, header indexes and browser storage excluded. Native tools may repair or skip games differently.",
  tools: [],
};
try {
  const copy = path.join(directory, "input.pgn");
  await copyFile(input, copy, constants.COPYFILE_FICLONE);
  for (const [name, executable, args] of [
    ["chess_db", parser, ["book", copy, "full"]],
    ["scoutfish", scoutfish, ["make", copy]],
  ]) {
    const started = performance.now();
    let stdout = "",
      stderr = "";
    const child = spawn(path.resolve(executable), args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (b) => {
      stdout += b.toString();
    });
    child.stderr.on("data", (b) => {
      stderr = (stderr + b.toString()).slice(-4096);
    });
    const exit = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    const ms = Math.round(performance.now() - started);
    if (exit !== 0) throw new Error(`${name} exited ${exit}: ${stderr}`);
    const stats = JSON.parse(stdout.slice(stdout.indexOf("{")));
    // Output paths are temporary and intentionally removed after measurement.
    delete stats["Book file"];
    delete stats["DB file"];
    report.tools.push({
      name,
      executable: path.resolve(executable),
      ms,
      stats,
    });
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
