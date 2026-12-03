import { BulkIndex } from "../src/bulk-index";
import { ChessDbIndex } from "../src/chessdb";
import { Scoutfish } from "../src/scoutfish";
import { START } from "../src/model";

self.onmessage = async () => {
  try {
    const bulk = new BulkIndex(), row = new ChessDbIndex(), scout = new Scoutfish();
    const modules = await Promise.all([bulk, row, scout].map(tool => (tool as any).load()));
    const before = modules.map(module => module.stackSave());
    let stable = true;
    // Exceeds the old one-megabyte argv stack budget even without segment queries.
    for (let i = 0; i < 12000; i++) {
      stable &&= (await bulk.key(START)).length === 32;
      if (i % 20 === 0) stable &&= (await row.key(START)).length === 16;
    }
    const built = await bulk.scout(new TextEncoder().encode('[Event "Stack test"]\n1.e4 e5 *'));
    let hits = 0;
    for (let i = 0; i < 100; i++) hits = (await scout.search(built.index, '{"white-move":"e4"}', [0])).length;
    self.postMessage({ stable, hits, before, after: modules.map(module => module.stackSave()) });
  } catch (error) { self.postMessage({ error: String(error) }); }
};
