import { describe, expect, it } from "vitest";
import { gameSortValue, compareGameValues, type GameSort } from "./game-sort";

describe("game column ordering", () => {
  it("sorts partial dates chronologically and keeps unknown dates last both ways", () => {
    const dates = ["????.??.??", "2025.10.??", "2025.??.??", "2026.01.02", "1999.12.31"];
    const ordered = (direction: GameSort["direction"]) => dates.slice().sort((a, b) =>
      compareGameValues(gameSortValue("date", a), gameSortValue("date", b), { column: "date", direction }));
    expect(ordered("desc")).toEqual(["2026.01.02", "2025.10.??", "2025.??.??", "1999.12.31", "????.??.??"]);
    expect(ordered("asc")).toEqual(["1999.12.31", "2025.??.??", "2025.10.??", "2026.01.02", "????.??.??"]);
  });
  it("compares Elo as numbers and does not treat a missing rating as zero", () => {
    const ratings = ["?", "900", "2700", "1200", "0"];
    ratings.sort((a, b) => compareGameValues(gameSortValue("whiteElo", a), gameSortValue("whiteElo", b), { column: "whiteElo", direction: "asc" }));
    expect(ratings).toEqual(["900", "1200", "2700", "?", "0"]);
  });
});
