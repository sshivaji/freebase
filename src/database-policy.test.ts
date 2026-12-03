import { describe, expect, it } from "vitest";
import { workingDatabase } from "./database-policy";
import type { Library } from "./model";
const library = (id: string, name: string, readOnly = false): Library => ({ id, name, readOnly, created: 0, count: 0 });
describe("working database selection", () => {
  const databases = [library("mine", "My games"), library("work", "Work"), library("study", "Endgames"), library("ref", "Reference", true)];
  it("prefers an explicit choice, then Work, without following reference browsing", () => {
    expect(workingDatabase(databases, "study", "ref")?.id).toBe("study");
    expect(workingDatabase(databases, "study", "mine")?.id).toBe("study");
    expect(workingDatabase(databases, "", "ref")?.id).toBe("work");
    expect(workingDatabase(databases, "", "mine")?.id).toBe("work");
  });
  it("never chooses a reference and recovers from deleted or newly protected preferences", () => {
    expect(workingDatabase(databases, "missing", "ref")?.id).toBe("work");
    expect(workingDatabase(databases, "ref", "ref")?.id).toBe("work");
    expect(workingDatabase(databases.map((l) => l.id === "work" ? { ...l, count: 10000 } : l), "work", "ref")?.id).toBe("mine");
    expect(workingDatabase([databases[3]], "ref", "ref")).toBeUndefined();
    expect(workingDatabase([databases[0], databases[2]], "", "study")?.id).toBe("study");
  });
});
