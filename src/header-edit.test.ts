import { describe, expect, it } from "vitest";
import { changePgnHeader, validateHeaderChange } from "./header-edit";
import { parseGame } from "./model";

describe("game-header changes", () => {
  it("preserves movetext exactly, including variations, diagrams and unusual spacing", () => {
    const body = '1. e4! {[%diagram] [%cal Ge2e4] A note}\n  (1. d4 d5) e5 *';
    const input = '\uFEFF[Event "Old \\"name\\""]\r\n[White "A"]\r\n[Black "B"]\r\n\r\n' + body;
    const output = changePgnHeader(input, { field: "Event", value: 'New "name" \\ path' });
    expect(output.slice(output.indexOf("1. e4"))).toBe(body);
    const tree = parseGame(output);
    expect(tree.headers.Event).toBe('New "name" \\ path');
    expect(tree.nodes.map((n) => n.uci)).toEqual(parseGame(input).nodes.map((n) => n.uci));
    expect(changePgnHeader(output, { field: "Event", value: tree.headers.Event })).toBe(output);
  });
  it("clears optional fields and retains required PGN placeholders", () => {
    const input = '[White "A"]\n[ECO "C20"]\n1.e4 *';
    expect(parseGame(changePgnHeader(input, { field: "White", value: "" })).headers.White).toBe("?");
    expect(parseGame(changePgnHeader(input, { field: "Date", value: "" })).headers.Date).toBe("????.??.??");
    expect(changePgnHeader(input, { field: "ECO", value: "" })).not.toContain("[ECO");
    expect(changePgnHeader(input, { field: "Opening", value: "" })).toBe(input);
  });
  it("normalizes supported metadata and rejects invalid or position-changing fields", () => {
    expect(validateHeaderChange({ field: "Date", value: "2025-10-??" }).value).toBe("2025.10.??");
    expect(validateHeaderChange({ field: "ECO", value: " b12 " }).value).toBe("B12");
    for (const [field, value] of [["FEN", "x"], ["Result", "1-0"], ["WhiteElo", "2400.5"], ["BlackElo", "-1"], ["ECO", "F99"], ["Date", "2025.13.01"], ["Event", "a\nb"]])
      expect(() => validateHeaderChange({ field, value })).toThrow();
  });
});
