import { describe, it, expect } from "vitest";
import { parseGame, serializeGame, mainline, playMove, blankGame } from "./model";
import { editTree, lineToPosition, mergeAnalysis, rememberEdit, restoreEdit, boundEditHistory, type EditState } from "./editor";

const state = (pgn = "1.e4 e5 (1...c5 2.Nf3 (2.Nc3) d6) 2.Nf3 Nc6 *"): EditState => {
  const tree = parseGame(pgn);
  return { tree, cleanTree: tree, current: 0, preferred: {}, dirty: false };
};
describe("analysis editing", () => {
  it("undoes and redoes more than 100 edits while replay does not consume history", () => {
    let s = state(), original = serializeGame(s.tree);
    for (let i = 0; i < 125; i++) {
      const tree = structuredClone(s.tree);
      tree.nodes[0].comment = `Edit ${i}`;
      s = rememberEdit(s, { ...s, tree });
      s = rememberEdit(s, { ...s, current: i % s.tree.nodes.length });
    }
    expect(s.undo).toHaveLength(125);
    for (let i = 0; i < 125; i++) s = restoreEdit(s, "undo");
    expect(serializeGame(s.tree)).toBe(original);
    expect(s.dirty).toBe(false);
    for (let i = 0; i < 125; i++) s = restoreEdit(s, "redo");
    expect(s.tree.nodes[0].comment).toBe("Edit 124");
  });
  it("shares count and memory limits across undo/redo, evicting distant and oversized snapshots", () => {
    const distant = state(), nearby = state();
    distant.tree.nodes[0].comment = "x".repeat(50000);
    const bounded = boundEditHistory([distant, nearby], [], { edits: 500, bytes: 16000 });
    expect(bounded.undo).toEqual([nearby]);
    expect(distant.tree.nodes[0].comment).toHaveLength(50000);
    const recent = state();
    const counted = boundEditHistory([distant, nearby], [recent], { edits: 2, bytes: 1000000 });
    expect(counted.undo).toEqual([nearby]);
    expect(counted.redo).toEqual([recent]);
  });
  it("copies only the route through the selected variation, preserving notes and the root", () => {
    const s = state('1.e4 {Kept} e5 (1...c5 2.Nf3 d6) 2.Bc4 1-0');
    const at = s.tree.nodes.find((n) => n.san === "Nf3")!.id;
    const copy = lineToPosition(s.tree, at);
    expect(mainline(copy).map((n) => n.san)).toEqual(["e4", "c5", "Nf3"]);
    expect(copy.headers.Result).toBe("*");
    expect(copy.nodes[1].comment).toBe("Kept");
    expect(parseGame(serializeGame(copy)).nodes.at(-1)!.fen).toBe(s.tree.nodes[at].fen);
    expect(s.tree.headers.Result).toBe("1-0");
  });
  it("starts a study at the selected position without losing later alternatives, and undoes it", () => {
    const s = state(); s.current = 1;
    const edited = rememberEdit(s, { ...s, ...editTree(s, "removePrevious") });
    expect(edited.current).toBe(0);
    expect(edited.tree.headers.FEN).toBe(s.tree.nodes[1].fen);
    expect(edited.tree.nodes[0].san).toBe("");
    expect(edited.tree.nodes[0].parent).toBeNull();
    expect(edited.tree.nodes[0].children.map((id) => edited.tree.nodes[id].san)).toEqual(["e5", "c5"]);
    const roundtrip = parseGame(serializeGame(edited.tree));
    expect(mainline(roundtrip).map((n) => n.san)).toEqual(["e5", "Nf3", "Nc6"]);
    expect(serializeGame(restoreEdit(edited, "undo").tree)).toBe(serializeGame(s.tree));
    const copied = lineToPosition(roundtrip, roundtrip.nodes.find((n) => n.san === "c5")!.id);
    expect(parseGame(serializeGame(copied)).nodes[0].fen).toBe(s.tree.nodes[1].fen);
  });
  it("undoes deletion, repairs IDs and restores branch navigation without reverting saved metadata", () => {
    let s = { ...state(), record: { revision: 4 } };
    s.current = s.tree.nodes.find((n) => n.san === "c5")!.id;
    const previous = serializeGame(s.tree);
    const edited = rememberEdit(s, { ...s, ...editTree(s, "deleteMove") });
    expect(edited.tree.nodes.some((n) => n.san === "c5")).toBe(false);
    expect(edited.tree.nodes[edited.current].san).toBe("e4");
    edited.tree.nodes.forEach((n, id) => expect(n.id).toBe(id));
    const saved = { ...edited, record: { revision: 5 }, cleanTree: edited.tree };
    const undone = restoreEdit(saved, "undo");
    expect(serializeGame(undone.tree)).toBe(previous);
    expect(undone.tree.nodes[undone.current].san).toBe("c5");
    expect(undone.record.revision).toBe(5);
    expect(undone.dirty).toBe(true);
    const redone = restoreEdit(undone, "redo");
    expect(redone.dirty).toBe(false);
    expect(serializeGame(redone.tree)).toBe(serializeGame(edited.tree));
  });
  it("does not record replay, clears redo after an edit and treats unchanged operations as clean", () => {
    const s = state();
    const replay = rememberEdit(s, { ...s, current: 1 });
    expect(replay.undo).toBeUndefined();
    const changed = rememberEdit(s, { ...s, ...editTree(s, "truncate"), dirty: true });
    const undone = restoreEdit(changed, "undo");
    expect(undone.dirty).toBe(false);
    const t = structuredClone(undone.tree);
    t.nodes[0].comment = "New idea";
    expect(rememberEdit(undone, { ...undone, tree: t }).redo).toEqual([]);
    expect(rememberEdit(s, { ...s, tree: structuredClone(s.tree), dirty: true }).dirty).toBe(false);
  });
  it("promotes a nested continuation, keeps alternate routes and truncates only the selected line", () => {
    const s = state();
    s.current = s.tree.nodes.find((n) => n.san === "Nc3")!.id;
    const promoted = editTree(s, "promote");
    expect(mainline(promoted.tree).map((n) => n.san)).toEqual(["e4", "c5", "Nc3"]);
    expect(promoted.tree.nodes).toHaveLength(s.tree.nodes.length);
    const cut = editTree({ ...s, current: 1 }, "truncate");
    expect(cut.tree.nodes.map((n) => n.san)).toEqual(["", "e4"]);
    const main = editTree(s, "removeVariations");
    expect(main.tree.nodes.map((n) => n.san)).toEqual(["", "e4", "e5", "Nf3", "Nc6"]);
    expect(main.tree.nodes[main.current].san).toBe("e4");
  });
  it("merges shared moves and annotations once, preserves headers/main line and replays null moves", () => {
    const target = state('[White "Owner"]\n1.e4! {Keep} e5 2.Nf3 *');
    const source = parseGame('[White "Source"]\n1.e4 $3 {New} c5 (1...e5 2.Bc4 -- 3.Qh5) *');
    const merged = mergeAnalysis(target, source);
    expect(merged.tree.headers.White).toBe("Owner");
    expect(mainline(merged.tree).map((n) => n.san)).toEqual(["e4", "e5", "Nf3"]);
    expect(merged.tree.nodes[1].nags).toEqual([1, 3]);
    expect(merged.tree.nodes[1].comment).toBe("Keep\nNew");
    const again = mergeAnalysis(merged, source);
    expect(serializeGame(again.tree)).toBe(serializeGame(merged.tree));
    expect(parseGame(serializeGame(merged.tree)).nodes.some((n) => n.san === "Qh5")).toBe(true);
    expect(target.tree.nodes).toHaveLength(4);
  });
  it("merges analysis from the displayed FEN and rejects unrelated roots atomically", () => {
    const target = state(); target.current = 1;
    const source = blankGame(target.tree.nodes[1].fen);
    playMove(source, 0, "c6");
    const merged = mergeAnalysis(target, source);
    expect(merged.tree.nodes[1].children.map((id) => merged.tree.nodes[id].san)).toEqual(["e5", "c5", "c6"]);
    const wrong = blankGame(source.nodes[1].fen);
    expect(() => mergeAnalysis(target, wrong)).toThrow("must start");
    expect(target.tree.nodes[1].children).toHaveLength(2);
  });
});
