import { describe, expect, it } from "vitest";
import { Preparation, preparationDrilldown, preparationFamilies, frequencyPercent, scorePercent } from "./preparation";
import { gameYear, openingGroup, reportHeaderMatches, playerNames } from "./report-filters";
const headers = (white: string, black: string, result: string, date: string, eco = "C00") => ({ White: white, Black: black, Result: result, Date: date, ECO: eco });
const add = (report: Preparation, data: Record<string, string>, id = "game") => report.add((name) => data[name] || "", id);

describe("player and opening preparation", () => {
  it("combines common-opening variations without merging colors or losing period counts", () => {
    const p = new Preparation({ db: "test", splitYear: 2023, search: { playerNames: ["Ann"] } });
    add(p, headers("Ann", "B", "1-0", "2020.01.01", "C00"), "old");
    add(p, headers("Ann", "B", "1/2-1/2", "2025.01.01", "C02"), "new");
    add(p, headers("B", "Ann", "0-1", "2024.01.01", "C02"));
    const groups = preparationFamilies(p.result().rows, { C00: "French Defense", C02: "French Defense: Advance Variation" });
    expect(groups).toHaveLength(2);
    const white = groups.find((r) => r.color === "white")!;
    expect(white.name).toBe("French Defense");
    expect(white.periods.all.games).toBe(2);
    expect(white.periods.earlier.games).toBe(1);
    expect(white.periods.recent.games).toBe(1);
    expect(white.latest?.id).toBe("new");
    expect(scorePercent(white.periods.all)).toBe(75);
    expect(preparationDrilldown({ playerNames: ["Ann"] }, 2023, white).openingCodes?.sort()).toEqual(["C00", "C02"]);
  });
  it("separates colors, aliases, time periods, unknown dates and unfinished results", () => {
    const p = new Preparation({ db: "test", splitYear: 2023, search: { playerNames: ["Ann", "A. Example"] } });
    add(p, headers("Ann", "B", "1-0", "2020.02.01"));
    add(p, headers("ann", "B", "1/2-1/2", "2024.??.??"), "partial");
    add(p, headers("A. Example", "B", "*", "????.??.??"));
    add(p, headers("B", "Ann", "0-1", "2022.01.01", "B20"));
    add(p, headers("B", "Ann", "1-0", "2025.01.01", "B20"));
    add(p, headers("Anna", "B", "1-0", "2024.01.01"));
    const report = p.result();
    expect(report.games).toBe(5);
    const white = report.rows.find((r) => r.color === "white")!, black = report.rows.find((r) => r.color === "black")!;
    expect(white.periods.all).toEqual({ games: 3, wins: 1, draws: 1, losses: 0, unfinished: 1 });
    expect(white.periods.earlier.games).toBe(1);
    expect(white.periods.recent.games).toBe(1);
    expect(white.periods.undated.games).toBe(1);
    expect(white.latest?.id).toBe("partial");
    expect(scorePercent(white.periods.all)).toBe(75);
    expect(scorePercent(black.periods.all)).toBe(50);
    expect(scorePercent(black.periods.earlier)).toBe(100);
    expect(scorePercent(black.periods.recent)).toBe(0);
  });
  it("has stable frequency denominators and never treats an unknown result as a loss", () => {
    const p = new Preparation({ db: "test", splitYear: 2023 });
    add(p, headers("A", "B", "*", "2023.01.01"));
    add(p, headers("C", "D", "1-0", "2023.01.01", ""));
    const result = p.result();
    expect(result.rows.map((r) => r.eco).sort()).toEqual(["C00", "Unclassified"]);
    expect(result.totals.white.all.games).toBe(2);
    expect(result.totals.black.all.games).toBe(0);
    expect(scorePercent(result.rows.find((r) => r.eco === "C00")!.periods.all)).toBeUndefined();
    expect(frequencyPercent(result.rows[0].periods.recent, result.totals.white.recent)).toBe(50);
    expect(frequencyPercent(result.rows[0].periods.earlier, result.totals.white.earlier)).toBeUndefined();
  });
  it("refuses to silently combine names that occur as opponents", () => {
    const p = new Preparation({ db: "test", splitYear: 2023, search: { playerNames: ["Ann", "Anna"] } });
    expect(() => add(p, headers("Ann", "Anna", "1-0", "2020.01.01"))).toThrow("appear as opponents");
  });
  it("drilldowns preserve aliases, position and rating limits and intersect date periods", () => {
    const search = { playerNames: ["Ann", "A. Example"], playerColor: "both" as const, position: "fen", yearFrom: 2000, yearTo: 2026, whiteMin: 2400 };
    expect(preparationDrilldown(search, 2023, { color: "black", eco: "B20" }, "earlier")).toEqual({ ...search, playerColor: "black", yearTo: 2022, openingCodes: ["B20"] });
    expect(preparationDrilldown(search, 2023, undefined, "recent")).toEqual({ ...search, yearFrom: 2023 });
    expect(() => new Preparation({ db: "test", splitYear: 2023, search: { yearFrom: 2025, yearTo: 2020 } })).toThrow("start year");
    expect(() => new Preparation({ db: "test", splitYear: NaN })).toThrow("comparison year");
  });
  it("handles partial dates and exact identity without inventing classifications", () => {
    expect(gameYear("2024.??.??")).toBe(2024);
    for (const date of ["????.??.??", "0000.01.01", "202x.01.01", "20245.01.01"]) expect(gameYear(date)).toBeUndefined();
    expect(playerNames([" Ann ", "ann", "", "A. Example"])).toEqual(["ann", "A. Example"]);
    expect(openingGroup(" c00 ")).toBe("C00");
    expect(openingGroup("Z99")).toBe("Unclassified");
    const h = headers("Ann", "Bob", "1-0", "2024.??.??", "");
    expect(reportHeaderMatches((name) => h[name as keyof typeof h] || "", { playerNames: ["ann"], playerColor: "white", yearFrom: 2024, yearTo: 2024, ecoGroup: "Unclassified" })).toBe(true);
    expect(reportHeaderMatches((name) => h[name as keyof typeof h] || "", { playerNames: ["Anna"] })).toBe(false);
    expect(reportHeaderMatches((name) => h[name as keyof typeof h] || "", { playerNames: ["Ann"], playerColor: "black" })).toBe(false);
  });
});
