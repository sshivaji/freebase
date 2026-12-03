import { callWasmMain } from "./wasm-main";
import { parseScoutQuery } from "./scout-query";
export const SCOUT_BUILD = "scout-2";
export interface ScoutHit { offset: number; plies: number[] }
export async function scoutOffsets(index: Blob) {
  const bytes = await index.arrayBuffer(), view = new DataView(bytes);
  if (bytes.byteLength < 12 || new TextDecoder().decode(bytes.slice(0, 8)) !== "FBSCOUT1") throw new Error("Invalid Scoutfish index; rebuild the position index.");
  const offsets: number[] = [];
  let at = 12;
  for (let i = 0; i < view.getUint32(8); i++) {
    if (at + 16 > bytes.byteLength) throw new Error("Truncated Scoutfish index.");
    offsets.push(Number(view.getBigUint64(at)));
    at += 16 + view.getUint16(at + 8) + 2 * view.getUint32(at + 12);
  }
  if (at !== bytes.byteLength) throw new Error("Invalid Scoutfish record length.");
  return offsets;
}
/** Real C++ Scoutfish, loaded only for pattern searches, inside the DB worker. */
export class Scoutfish {
  private module?: Promise<any>;
  private output: string[] = [];
  private load() {
    return (this.module ||= (async () => {
      const base = new URL(import.meta.env.BASE_URL + "scoutfish/", self.location.origin).href;
      const factory = await import(/* @vite-ignore */ base + "scoutfish.mjs?v=" + SCOUT_BUILD);
      const m = await factory.default({ noInitialRun: true, locateFile: (name: string) => base + name + "?v=" + SCOUT_BUILD, print: (s: string) => this.output.push(s), printErr: () => {} });
      return m;
    })().catch((e) => { this.module = undefined; throw e; }));
  }
  async search(index: Blob, query: string, offsets: number[]): Promise<ScoutHit[]> {
    const canonical = JSON.stringify(parseScoutQuery(query));
    const m = await this.load();
    // A segment is bounded by its 4–8 MiB PGN batch. Read it once: WORKERFS
    // otherwise crosses FileReaderSync for every small C++ stream buffer.
    const bytes = new Uint8Array(await index.arrayBuffer());
    try {
      m.FS.writeFile("/index.scout", bytes);
      m.FS.writeFile("/query.json", canonical);
      m.FS.writeFile("/offsets.json", JSON.stringify(offsets));
      this.output = [];
      const code = callWasmMain(m, ["/index.scout", "/query.json", "/offsets.json"]);
      const result = JSON.parse(this.output.join("\n"));
      if (code || result.error) throw new Error(result.error || "Scoutfish search failed");
      return result.hits;
    } finally {
      for (const path of ["/index.scout", "/query.json", "/offsets.json"]) if (m.FS.analyzePath(path).exists) m.FS.unlink(path);
    }
  }
}
