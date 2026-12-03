/** Keep a partial import usable and distinguish browser I/O limits from bad PGN. */
export function importFailure(error: unknown, imported: number): string {
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : "";
  const saved = imported ? `${imported.toLocaleString()} games were saved before import stopped. ` : "Import stopped before any games were saved. ";
  if (name === "QuotaExceededError" || /quota.*exceed|storage.*full|not enough.*space/i.test(message))
    return saved + "This browser has reached its storage limit. Export databases you need before removing them, or use a regular browser profile with more available storage. Your source file is unchanged.";
  if (name === "NotReadableError" || /requested file could not be read|failed to fetch|error when attempting to fetch resource/i.test(message))
    return saved + "The browser could not read an import file or data block. Keep the source file available and retry. For a large database, use a regular browser window: private sessions can reach a separate memory limit. Your source file is unchanged.";
  return saved + message;
}
