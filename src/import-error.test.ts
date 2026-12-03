import { expect, it } from "vitest";
import { importFailure } from "./import-error";
it("explains storage and read failures without claiming a private-session limit is proven", () => {
  expect(importFailure(new DOMException("Quota exceeded", "QuotaExceededError"), 12)).toContain("12 games were saved");
  expect(importFailure(new DOMException("Quota exceeded", "QuotaExceededError"), 12)).toContain("storage limit");
  expect(importFailure(new TypeError("Failed to fetch"), 12)).toContain("private sessions can reach");
  expect(importFailure(new DOMException("File unavailable", "NotReadableError"), 0)).toContain("before any games were saved");
  expect(importFailure(new Error("Malformed PGN"), 4)).toBe("4 games were saved before import stopped. Malformed PGN");
});
