import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
for (const [script, args] of [["scripts/build-chessdb.mjs", ["--native"]], ["scripts/build-scoutfish.mjs", ["--native"]], ["node_modules/vitest/vitest.mjs", ["run", "src/scoutfish.test.ts"]]]) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, stdio: "inherit", env: { ...process.env, FREEBASE_NATIVE_SCOUT: root + "node_modules/.cache/scoutfish-native", FREEBASE_NATIVE_CHESSDB: root + "node_modules/.cache/chessdb-native" } });
  if (result.error) throw result.error;
  if (result.status) process.exit(result.status);
}
