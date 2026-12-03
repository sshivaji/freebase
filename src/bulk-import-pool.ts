import { BulkIndex, type NativeMeta, type TreeSummary } from "./bulk-index";
export const MAX_IMPORT_WORKERS = 10;

export function importWorkerCount(
  bytes: number,
  hardware = navigator.hardwareConcurrency || 2,
) {
  // Leave cores for the UI/engines; small imports avoid worker startup costs.
  if (bytes < 32 * 1024 * 1024 || typeof Worker === "undefined") return 1;
  return Math.max(1, Math.min(MAX_IMPORT_WORKERS, hardware - 2));
}
type RawBuild = Awaited<ReturnType<BulkIndex["buildRaw"]>>;
interface Prepared extends RawBuild {
  trees?: Record<string, TreeSummary>;
  catalog?: Blob;
}
interface Result {
  source: Uint8Array<ArrayBuffer>;
  built: Prepared;
}
type Settled = { result: Result } | { error: Error };
const boundaryError = (offset: number) =>
  new Error(
    `Cannot find a complete game within 8 MiB near file byte ${offset}. This limit is per game, not per database. The game may be oversized or have malformed annotations; completed batches are saved.`,
  );

class ImportSlot {
  private worker = new Worker(
    new URL("./bulk-import.worker.ts", import.meta.url),
    { type: "module" },
  );
  private resolve?: (result: Settled) => void;
  private error?: Error;
  constructor() {
    this.worker.onmessage = ({ data }) => {
      const resolve = this.resolve;
      this.resolve = undefined;
      resolve?.(
        data.error ? { error: new Error(data.error) } : { result: data },
      );
    };
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.fail(new Error(e.message || "Database import worker failed"));
    };
    this.worker.onmessageerror = () =>
      this.fail(new Error("Cannot read database import worker result"));
  }
  private fail(error: Error) {
    this.error = error;
    this.resolve?.({ error });
    this.resolve = undefined;
  }
  run(source: Uint8Array<ArrayBuffer>) {
    if (this.error) return Promise.resolve<Settled>({ error: this.error });
    if (this.resolve) throw new Error("Import worker already in use");
    return new Promise<Settled>((resolve) => {
      this.resolve = resolve;
      try {
        this.worker.postMessage({ bytes: source }, [source.buffer]);
      } catch (e) {
        this.fail(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }
  close() {
    this.worker.terminate();
    this.fail(new Error("Import cancelled"));
  }
}

/** Only complete PGN records are scheduled. Results commit in source order,
 * regardless of worker completion order. Prefetch and memory are bounded by
 * the worker count, and cancellation terminates every pending child worker. */
export async function* importBatches(
  file: File,
  native: BulkIndex,
  workers: number,
  stopped: () => boolean,
) {
  if (workers <= 1) {
    let offset = 0,
      size = 4 * 1024 * 1024;
    while (offset < file.size && !stopped()) {
      const bytes = new Uint8Array(
        await file.slice(offset, offset + size).arrayBuffer(),
      );
      const built = await native.build(
        bytes,
        offset + bytes.length >= file.size,
      );
      if (!built.meta.consumed) {
        if (size >= 8 * 1024 * 1024) throw boundaryError(offset);
        size *= 2;
        continue;
      }
      offset += built.meta.consumed;
      size = 4 * 1024 * 1024;
      yield {
        source: bytes.slice(0, built.meta.consumed),
        built: built as Prepared & { meta: NativeMeta },
      };
    }
    return;
  }
  const slots: ImportSlot[] = [];
  const queue: Promise<Settled>[] = [];
  let offset = 0,
    nextSlot = 0,
    fillFailed = false;
  const limit = Math.max(1, Math.min(MAX_IMPORT_WORKERS, workers));
  const fill = async () => {
    while (
      !fillFailed &&
      queue.length < limit &&
      offset < file.size &&
      !stopped()
    ) {
      try {
        let size = 4 * 1024 * 1024;
        let source: Uint8Array<ArrayBuffer>, consumed: number;
        for (;;) {
          source = new Uint8Array(
            await file.slice(offset, offset + size).arrayBuffer(),
          );
          consumed = await native.split(
            source,
            offset + source.length >= file.size,
          );
          if (consumed) break;
          if (size >= 8 * 1024 * 1024) throw boundaryError(offset);
          size *= 2;
        }
        if (stopped()) break;
        source = source.slice(0, consumed);
        offset += consumed;
        const slot = nextSlot++ % limit;
        slots[slot] ||= new ImportSlot();
        queue.push(slots[slot].run(source));
      } catch (error) {
        // Commit earlier complete batches before surfacing a later prefetch
        // failure. Otherwise the initial prefetch can discard all useful work.
        fillFailed = true;
        queue.push(
          Promise.resolve({
            error: error instanceof Error ? error : new Error(String(error)),
          }),
        );
      }
    }
  };
  try {
    await fill();
    while (queue.length && !stopped()) {
      const next = await queue.shift()!;
      if (stopped()) break;
      if ("error" in next) throw next.error;
      const { source, built } = next.result;
      const meta: NativeMeta = JSON.parse(
        new TextDecoder().decode(built.metadata),
      );
      if (meta.consumed !== source.length)
        throw new Error("Incomplete parallel import batch");
      yield { source, built: { ...built, meta } };
      await fill();
    }
  } finally {
    for (const slot of slots) slot?.close();
  }
}
