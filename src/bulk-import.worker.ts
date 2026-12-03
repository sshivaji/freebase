import { BulkIndex, commonTrees, type NativeMeta } from "./bulk-index";
import { catalog, packed } from "./bulk-catalog";

const native = new BulkIndex();
// One in-flight batch per worker. Source/index/metadata buffers are transferred,
// not cloned, and immutable compressed catalogs/Blob indexes can be shared.
self.onmessage = async ({
  data,
}: MessageEvent<{ bytes: Uint8Array<ArrayBuffer> }>) => {
  try {
    const built = await native.buildRaw(data.bytes, true);
    const meta: NativeMeta = JSON.parse(
      new TextDecoder().decode(built.metadata),
    );
    const active = Uint8Array.from(meta.games, (g) => Number(!g.error));
    const trees = commonTrees(built.bytes, active);
    const headers = await packed(catalog(meta.games));
    self.postMessage(
      { source: data.bytes, built: { ...built, trees, catalog: headers } },
      {
        transfer: [
          data.bytes.buffer,
          built.bytes.buffer,
          built.metadata.buffer,
          built.filter.buffer,
        ],
      },
    );
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
