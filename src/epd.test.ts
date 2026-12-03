import { describe, expect, it } from "vitest";
import { EpdByteStream, parseEpd, positionEpd } from "./epd";
import { START, mainline, parseGame, serializeGame } from "./model";

const start = START.split(" ").slice(0, 4).join(" ");
describe("EPD positions", () => {
  it("replays the supplied PV and alternative best moves while preserving comments and unknown operations", () => {
    const raw = `${start} id "Opening; test"; bm d4 e4; pm e4; pv e4 e5 Nf3; am f3; c0 "Keep this idea"; Vendor_1 "a\\\"b";`;
    const tree = parseEpd(raw);
    expect(tree.headers.Event).toBe("Opening; test");
    expect(mainline(tree).map((node) => node.san)).toEqual(["e4", "e5", "Nf3"]);
    expect(tree.nodes[0].children.map((id) => tree.nodes[id].san)).toEqual(["e4", "d4"]);
    expect(tree.nodes[0].comment).toContain("Avoid (EPD): f3");
    const recovered = parseGame(serializeGame(tree));
    expect(recovered.headers.EPD).toBe(raw);
    expect(recovered.nodes[0].comment).toContain("Keep this idea");
  });
  it("preserves fullmove/halfmove counters and converts supplied evaluations to White's perspective", () => {
    const fen = '4k3/8/8/8/8/8/8/4K3 b - -';
    const tree = parseEpd(`${fen} hmvc 7; fmvn 23; pv Kf7 Kf2; ce 125;`);
    expect(tree.nodes[0].fen).toBe(`${fen} 7 23`);
    expect(tree.nodes[0].comment).toContain('[%eval -1.25]');
    expect(serializeGame(tree)).toContain('23... Kf7');
    expect(parseEpd(`${start} ce 32766;`).nodes[0].comment).toContain('[%eval #1]');
    expect(parseEpd(`${fen} ce -32765;`).nodes[0].comment).toContain('[%eval #1]');
  });
  it("handles castling, en passant and underpromotion in solution lines", () => {
    expect(mainline(parseEpd('4k3/8/8/8/8/8/8/4K2R w K - bm O-O;'))[0].san).toBe('O-O');
    expect(mainline(parseEpd('4k3/8/8/3pP3/8/8/8/4K3 w - d6 pv exd6 Kd7;'))[0].san).toBe('exd6');
    expect(mainline(parseEpd('4k3/P7/8/8/8/8/8/4K3 w - - bm a8=N;'))[0].san).toBe('a8=N');
  });
  it("rejects malformed or illegal records instead of inventing moves", () => {
    for (const ops of ['bm e5;', 'pv e4 e6 e5 e4;', 'hmvc -1;', 'fmvn 0;', 'ce -32767;', 'id "unclosed;', 'id "One"; id "Two";', 'pm d4; pv e4;', 'bm e4'])
      expect(() => parseEpd(`${start} ${ops}`)).toThrow();
    expect(() => parseEpd('8/8/8/8/8/8/8/4K3 w - -')).toThrow();
    expect(() => parseEpd('8/8/8/8/8/8/4k3/4K3 w - -')).toThrow('just moved');
  });
  it("decodes arbitrary byte boundaries, blank lines and legacy names and recovers after a bad record", () => {
    const raw = new TextEncoder().encode(`\uFEFF# Collection\r\n${start} id "Pérez"; bm e4;\r\ninvalid\n\n${start} bm d4;`);
    const parser = new EpdByteStream();
    const results = [...raw].flatMap((byte) => parser.push(Uint8Array.of(byte)));
    results.push(...parser.push(undefined, true));
    expect(results.map((record) => record.line)).toEqual([2, 3, 5]);
    expect(parseGame(results[0].pgn!).headers.Event).toBe('Pérez');
    expect(results[1].error).toBeTruthy();
    expect(mainline(parseGame(results[2].pgn!))[0].san).toBe('d4');
    const legacy = Uint8Array.from(`${start} id "Müller";`, (char) => char.charCodeAt(0));
    expect(parseGame(new EpdByteStream().push(legacy, true)[0].pgn!).headers.Event).toBe('Müller');
  });
  it("bounds a malformed record without swallowing the following position", () => {
    const parser = new EpdByteStream();
    const result = parser.push(new TextEncoder().encode('x'.repeat(100000) + `\n${start} bm e4;`), true);
    expect(result[0].error).toContain('64 KiB');
    expect(result[0].raw.length).toBe(65536);
    expect(result[1].pgn).toBeTruthy();
  });
  it("exports the displayed position and continuation and roundtrips clocks and quoted identifiers", () => {
    const tree = parseGame('[Event "A study"]\n1.e4 e5 2.Nf3 (2.Bc4) Nc6 *');
    tree.headers.Event = 'A "quoted" study; C:\\Chess';
    const epd = positionEpd(tree, 1), again = parseEpd(epd);
    expect(again.headers.Event).toBe(tree.headers.Event);
    expect(again.nodes[0].fen).toBe(tree.nodes[1].fen);
    expect(mainline(again).map((node) => node.san)).toEqual(['e5', 'Nf3', 'Nc6']);
    expect(epd).not.toContain('Bc4');
  });
});
