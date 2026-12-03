import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGame, pathTo } from "./model";
import { bookmarkPosition, restoreBookmarkPosition, readGameBookmark, saveGameBookmark, type GameBookmark } from "./resume-game";

const tree = () => parseGame('1.e4 e5 (1...c5 2.Nf3 d6) 2.Nf3 Nc6 *');
const bookmark = (): GameBookmark => ({ db: "db", game: "game", ...bookmarkPosition(tree(), 0, {}) });
afterEach(() => vi.unstubAllGlobals());

describe("resume last viewed game", () => {
  it("restores a variation and its chosen continuation after node IDs and mainline order change", () => {
    const source = tree();
    const selected = source.nodes.find((n) => n.san === "d6")!.id;
    const preferred: Record<number, number> = {};
    for (const node of pathTo(source, selected)) preferred[node.parent!] = node.id;
    const stored = { ...bookmark(), ...bookmarkPosition(source, selected, preferred) };
    const reordered = parseGame('1.e4 c5 (1...e5 2.Nf3 Nc6) 2.Nf3 d6 *');
    const restored = restoreBookmarkPosition(reordered, stored);
    expect(reordered.nodes[restored.current].san).toBe("d6");
    expect(restored.changed).toBe(false);
    const atRoot = restoreBookmarkPosition(reordered, { ...stored, path: [] });
    const e4 = atRoot.preferred[0];
    expect(reordered.nodes[atRoot.preferred[e4]].san).toBe("c5");
    expect(atRoot.current).toBe(0);
  });
  it("stops at an existing ancestor after deletion and never reuses a path from another root", () => {
    const stored = { ...bookmark(), path: ["e2e4", "c7c5", "g1f3", "d7d6"] };
    const changed = parseGame('1.e4 e5 *');
    const restored = restoreBookmarkPosition(changed, stored);
    expect(changed.nodes[restored.current].san).toBe("e4");
    expect(restored.changed).toBe(true);
    expect(restoreBookmarkPosition(changed, { ...stored, root: "different root" })).toEqual({ current: 0, preferred: {}, changed: true });
  });
  it("round trips one bookmark, clears it, and tolerates corrupt or blocked storage", () => {
    let data = "";
    vi.stubGlobal("localStorage", {
      getItem: () => data || null,
      setItem: (_key: string, value: string) => { data = value; },
      removeItem: () => { data = ""; },
    });
    expect(saveGameBookmark(bookmark())).toBe(true);
    expect(readGameBookmark()).toEqual(bookmark());
    expect(saveGameBookmark(null)).toBe(true);
    expect(readGameBookmark()).toBe(null);
    for (const value of ["not json", JSON.stringify({ ...bookmark(), path: ["invalid"] }), JSON.stringify({ ...bookmark(), game: "" })]) {
      data = value;
      expect(readGameBookmark()).toBe(null);
    }
    vi.stubGlobal("localStorage", { getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("full"); }, removeItem: () => { throw Error("blocked"); } });
    expect(readGameBookmark()).toBe(null);
    expect(saveGameBookmark(bookmark())).toBe(false);
    expect(saveGameBookmark(null)).toBe(false);
  });
});
