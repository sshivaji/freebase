import { beforeAll, describe, expect, it } from "vitest";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseScoutQuery, scoutPresets, boardMaterial, isDesignator } from "./scout-query";
let parser: any, engine: any, pOutput: string[] = [], sOutput: string[] = [];
beforeAll(async () => {
  const p = await import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), "public/chessdb/chessdb.mjs")).href);
  const s = await import(/* @vite-ignore */ pathToFileURL(join(process.cwd(), "public/scoutfish/scoutfish.mjs")).href);
  parser = await p.default({ print: (s: string) => pOutput.push(s), printErr: () => {} });
  engine = await s.default({ print: (s: string) => sOutput.push(s), printErr: () => {} });
});
function build(games: string[]) {
  const pgn = games.map((g, i) => `[Event "Pattern ${i}"]\n${g}`).join("\n\n");
  parser.FS.writeFile("/input.pgn", pgn); pOutput = [];
  parser.callMain(["bulk-scout", "/input.pgn", "/index", "1"]);
  const result = JSON.parse(pOutput.join("\n"));
  expect(result.error).toBeUndefined();
  const bytes = parser.FS.readFile("/index.scout");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offsets: number[] = [];
  let at = 12;
  for (let i = 0; i < view.getUint32(8); i++) { offsets.push(Number(view.getBigUint64(at))); at += 16 + view.getUint16(at + 8) + 2 * view.getUint32(at + 12); }
  engine.FS.writeFile("/index.scout", bytes);
  return { ...result, bytes, offsets, pgn };
}
function query(q: any, offsets: number[]) {
  engine.FS.writeFile("/query.json", JSON.stringify(q)); engine.FS.writeFile("/offsets.json", JSON.stringify(offsets)); sOutput = [];
  engine.callMain(["/index.scout", "/query.json", "/offsets.json"]);
  return JSON.parse(sOutput.join("\n"));
}
function plies(pgn: string, q: any) {
  const built = build([pgn]); expect(built.games).toBe(1); expect(built.rejected).toBe(0);
  const result = query(q, built.offsets); expect(result.error).toBeUndefined();
  return result.hits.map((h: any) => h.plies);
}
const sicilian = "1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 *";
const promo = '[FEN "7k/P7/8/8/8/8/8/7K w - - 0 83"]\n83.a8=Q+ Kg7 84.Qa7+ *';
const endgame = '[FEN "7k/8/8/8/7r/8/P7/KR6 w - - 0 50"]\n50.Rb2 Kg7 51.Rb3 *';
describe("Scoutfish C++ pattern search", () => {
  it.each([
    [{ pattern: ["Nd4", "pd6"] }, [[7]]],
    [{ pattern: ["N[c-e3-5]"] }, [[7]]],
    [{ empty: ["d4"], "white-move": "e4" }, [[1]]],
    [{ empty: ["d4"], "white-move": "d4" }, []],
    [{ sequence: [{"white-move":"e4"}, {"black-move":"a6"}] }, [[1, 10]]],
    [{ streak: [{"white-move":"e4"}, {"black-move":"c5"}, {"white-move":"Nf3"}] }, [[1, 2, 3]]],
    [{ streak: [{"white-move":"e4"}, {"black-move":"d6"}] }, []],
    [{ "white-move": "Nxd4" }, [[7]]],
    [{ "white-move": "Nd4" }, []],
    [{ captured: "P", moved: "N" }, [[7]]],
    [{ captured: "N" }, []],
    [{ captured: "", moved: "N", stm: "black" }, [[3]]],
    [{ "black-move": "cxd4" }, [[6]]],
    [{ "black-move": "exd4" }, []],
  ])("matches rules %j", (q, expected) => { expect(plies(sicilian, q)).toEqual(expected); });
  it("distinguishes promotion types and continues after promotion", () => {
    expect(plies(promo, {"white-move":"a8=Q"})).toEqual([[1]]);
    expect(plies(promo, {"white-move":"a8=N"})).toEqual([]);
    expect(plies(promo, {pattern:["Qa7"]})).toEqual([[3]]);
  });
  it("matches FEN roots, material and side to move without absolute move numbering", () => {
    expect(plies(endgame, {material:"KRPKR",stm:"white"})).toEqual([[0]]);
    expect(plies(endgame, {material:"KRKRP"})).toEqual([]);
    expect(plies(endgame, {pattern:["Rb3"]})).toEqual([[3]]);
    expect(plies('[FEN "7k/8/8/8/8/8/8/K7 b - - 0 83"]\n*', {material:"KK",stm:"black"})).toEqual([[0]]);
  });
  it("handles captures, en passant and quiet promotions without stale captures", () => {
    expect(plies('[FEN "7k/8/8/3pP3/8/8/8/4K3 w - d6 0 2"]\n2.exd6 Kg7 3.d7 *', {captured:"P"})).toEqual([[1]]);
    expect(plies(promo, {captured:"P"})).toEqual([]);
    expect(plies("1.e4 d5 2.exd5 -- 3.d4 *", {captured:"P",stm:"white"})).toEqual([]);
    expect(plies("1.e4 -- 2.e5 *", {pattern:["Pe5"]})).toEqual([[3]]);
  });
  it("matches castling sides and SAN disambiguation", () => {
    const castles = '[FEN "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 10"]\n10.O-O O-O-O *';
    expect(plies(castles, {"white-move":"O-O+"})).toEqual([[1]]);
    expect(plies(castles, {"white-move":"O-O-O"})).toEqual([]);
    const knights = '[FEN "7k/8/8/8/8/8/8/1N2KN2 w - - 0 1"]\n1.Nbd2 *';
    expect(plies(knights, {"white-move":"Nbd2"})).toEqual([[1]]);
    expect(plies(knights, {"white-move":"Nfd2"})).toEqual([]);
    expect(plies(knights, {"white-move":"Nb1d2"})).toEqual([[1]]);
  });
  it("supports geometric attacks and respects sliding blockers", () => {
    expect(plies('[FEN "7k/8/5q2/3N4/8/8/8/K7 w - - 0 1"]\n*', {attack:[["N??","q??"]]})).toEqual([[0]]);
    expect(plies('[FEN "7k/8/8/8/q7/8/P7/R6K w - - 0 1"]\n*', {attack:[["R??","q??"]]})).toEqual([]);
  });
  it("does not mix side variations with main-line sequences", () => {
    expect(plies("1.e4 (1.d4 d5 2.c4) e5 2.Nf3 *", {pattern:["Pc4"]})).toEqual([]);
    expect(plies("1.e4 (1.d4 d5 2.c4) e5 2.Nf3 *", {sequence:[{"white-move":"e4"},{"white-move":"Nf3"}]})).toEqual([[1,3]]);
  });
  it("keeps earlier sequence prefixes when a later streak fails and allows overlaps", () => {
    expect(plies(sicilian, {sequence:[{"white-move":"e4"},{streak:[{pattern:["Nd4"]},{"black-move":"a6"}]}]})).toEqual([[1,9,10]]);
    expect(plies("1.Nf3 Nf6 2.Ng1 Ng8 3.e4 *", {streak:[{pattern:["Pe2"]},{pattern:["Pe2"]},{"white-move":"e4"}]})).toEqual([[3,4,5]]);
  });
  it("handles long main lines beyond Scout's original 1024-state stack", () => {
    const moves = Array.from({length:300},(_,i)=>`${i*2+1}.Nf3 Nf6 ${i*2+2}.Ng1 Ng8`).join(" ");
    expect(plies(moves + " 601.e4 *", {"white-move":"e4"})).toEqual([[1201]]);
  });
  it("filters byte offsets without matching excluded games and resets state per game", () => {
    const b = build([sicilian, "1.d4 d5 *", "1.e4 e5 *"]);
    expect(query({"white-move":"e4"}, [b.offsets[2]]).hits).toEqual([{offset:b.offsets[2],plies:[1]}]);
    expect(query({pass:""}, []).hits).toEqual([]);
    expect(query({moved:"N"}, b.offsets).hits.map((h:any)=>h.offset)).toEqual([b.offsets[0]]);
  });
  it("rejects malformed query rules in C++ too", () => {
    const b = build([sicilian]);
    for (const q of [{pattern:["Nx99"]},{white_move:"e4"},{"white-move":"x"},{sequence:[]},{material:"K"},{stm:"BLUE"},{"offsets-from-file":"/secret"}]) expect(query(q,b.offsets).error, JSON.stringify(q)).toBeTruthy();
  });
  it("reports rejected PGNs and keeps source offsets stable", () => {
    const b = build(["1.e5 *", sicilian]); expect(b.rejected).toBe(1);
    expect(query({pattern:["Nd4"]}, b.offsets).hits).toEqual([{offset:b.offsets[0],plies:[7]}]);
  });
});
it("validates UI queries and reusable examples without silently ignored fields", () => {
  scoutPresets.forEach((p)=>expect(parseScoutQuery(JSON.stringify(p.query))).toEqual(p.query));
  for(const q of [{pattern:[]},{pattern:["N[z4]"]},{pattern:["N[h-a]"]},{sequence:[{streak:[]}]},{"white-move":"e8=K"},{attack:[["N??"]]},{pass:"",offsets:[0]},[]]) expect(()=>parseScoutQuery(JSON.stringify(q))).toThrow();
  expect(isDesignator("P[f-h1-3]")).toBe(true);
  expect(isDesignator("N[a1,c4]")).toBe(true);
  expect(boardMaterial('7k/8/8/8/7r/8/P7/KR6 w - - 0 50')).toBe("KRPKR");
});
it.skipIf(!process.env.FREEBASE_NATIVE_SCOUT || !process.env.FREEBASE_NATIVE_CHESSDB)("agrees with compiled native Scoutfish and chess_db", () => {
  const dir = mkdtempSync(join(tmpdir(), "freebase-scout-"));
  try {
    const b = build([sicilian, promo, endgame, "1.f3 e5 2.g4 Qh4# 0-1"]);
    writeFileSync(join(dir,"input.pgn"), b.pgn);
    const native = JSON.parse(execFileSync(process.env.FREEBASE_NATIVE_CHESSDB!, ["bulk-scout", join(dir,"input.pgn"),join(dir,"out"),"1"], {encoding:"utf8"}));
    expect(native.error).toBeUndefined();
    expect(new Uint8Array(readFileSync(join(dir,"out.scout")))) .toEqual(b.bytes);
    writeFileSync(join(dir,"offsets.json"),JSON.stringify(b.offsets));
    for(const q of [ {pattern:["Nd4"]}, {material:"KRPKR"}, {"white-move":"a8=Q"}, {"result-type":"mate"}, {sequence:[{"white-move":"e4"},{pattern:["Nd4"]}]}, {attack:[["N??","p??"]]}, {captured:"P"} ]) {
      writeFileSync(join(dir,"query.json"),JSON.stringify(q));
      const result=JSON.parse(execFileSync(process.env.FREEBASE_NATIVE_SCOUT!,[join(dir,"out.scout"),join(dir,"query.json"),join(dir,"offsets.json")],{encoding:"utf8"}));
      expect(query(q,b.offsets)).toEqual(result);
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
