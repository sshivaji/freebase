import { mixedText } from "./pgn-stream";
import { callWasmMain } from "./wasm-main";

export interface ScidSource {
  id: string;
  version: 4 | 5;
  index: Blob;
  names: Blob;
  games: Blob;
}

interface ScidModule {
  FS: {
    mkdir(path: string): void;
    mount(fileSystem: unknown, options: { blobs: { name: string; data: Blob }[] }, path: string): void;
    unmount(path: string): void;
    filesystems: { WORKERFS: unknown };
    readFile(path: string): Uint8Array;
    analyzePath(path: string): { exists: boolean };
    unlink(path: string): void;
  };
  callMain(args: string[]): number;
  stackSave(): number;
  stackRestore(value: number): void;
}

/** SCID stores game records in the original files. WORKERFS keeps the files
 * disk-backed and reads only the pieces needed by the codec. */
export class ScidReader {
  private module?: Promise<ScidModule>;
  private mounted?: string;
  private output: string[] = [];
  private pending: Promise<unknown> = Promise.resolve();

  private load() {
    return this.module ||= (async () => {
      const base = new URL(`${import.meta.env.BASE_URL}scid/`, self.location.origin);
      const factory = await import(/* @vite-ignore */ new URL("scid.mjs?v=1", base).href);
      const module: ScidModule = await factory.default({
        noInitialRun: true,
        locateFile: (name: string) => new URL(`${name}?v=1`, base).href,
        print: (line: string) => this.output.push(line),
        printErr: () => {},
      });
      module.FS.mkdir("/scid-files");
      return module;
    })().catch(error => { this.module = undefined; throw error; });
  }

  private call(module: ScidModule, args: string[]) {
    this.output = [];
    const code = callWasmMain(module, args);
    const result = JSON.parse(this.output.join("\n")) as { error?: string };
    if (code || result.error) throw new Error(result.error || "Unable to read this SCID database.");
  }

  pgn(source: ScidSource, game: number): Promise<string> {
    // The codec has one active database and a shared output file per worker.
    const task = this.pending.then(async () => {
      const module = await this.load();
      try {
        if (this.mounted !== source.id) {
          this.call(module, ["close"]);
          if (this.mounted) module.FS.unmount("/scid-files");
          const { version } = source;
          module.FS.mount(module.FS.filesystems.WORKERFS, { blobs: [
            { name: `data.si${version}`, data: source.index },
            { name: `data.sn${version}`, data: source.names },
            { name: `data.sg${version}`, data: source.games },
          ] }, "/scid-files");
          this.call(module, ["open", `/scid-files/data.si${version}`]);
          this.mounted = source.id;
        }
        this.call(module, ["games", String(game), "1", "/game.pgn"]);
        return mixedText(module.FS.readFile("/game.pgn"));
      } catch (error) {
        this.module = undefined;
        this.mounted = undefined;
        throw error;
      } finally {
        if (module.FS.analyzePath("/game.pgn").exists) module.FS.unlink("/game.pgn");
      }
    });
    this.pending = task.catch(() => {});
    return task;
  }
}
