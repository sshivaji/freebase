import { afterEach, expect, test, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

test("Blob-rejecting storage preserves binary bytes and File metadata across serialization", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  const original = IDBObjectStore.prototype.put;
  const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
    if (value instanceof Blob) throw new DOMException("Blob storage unavailable", "DataCloneError");
    return original.call(this, value, key);
  });
  const { storeBinary, readBinary } = await import("./storage-binary");
  const bytes = new Uint8Array([0, 255, 1, 128]);
  const file = new File([bytes], "positions.bin", { type: "application/octet-stream", lastModified: 42 });
  const record = { id: "example", file, index: new Blob([bytes]), active: new Uint8Array([1, 0]), count: 2 };
  const stored = await storeBinary(record);
  expect(stored.file).not.toBeInstanceOf(Blob);
  const restored = readBinary<typeof record[]>(structuredClone([stored]))[0];
  expect(restored.file).toBeInstanceOf(File);
  expect(restored.file.name).toBe("positions.bin");
  expect(restored.file.lastModified).toBe(42);
  expect(restored.file.type).toBe("application/octet-stream");
  expect(new Uint8Array(await restored.file.arrayBuffer())).toEqual(bytes);
  expect(new Uint8Array(await restored.index.arrayBuffer())).toEqual(bytes);
  expect(restored.active).toEqual(record.active);
  expect(restored.count).toBe(2);
  await storeBinary(record);
  expect(put).toHaveBeenCalledTimes(1); // A single capability probe, not a failed write per batch.
  const old = readBinary<typeof record>(record);
  expect(old.file).toBe(file); // Existing Blob databases need no migration.
});

test("normal storage retains Blob handles instead of copying each index into memory", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  const { storeBinary } = await import("./storage-binary");
  const blob = new Blob(["index"]);
  const read = vi.spyOn(blob, "arrayBuffer");
  const record = { id: "example", blob };
  expect(await storeBinary(record)).toBe(record);
  expect(read).not.toHaveBeenCalled();
});
