import type { Library } from "./model";

// Older imported databases have no access flag. Protect large collections too,
// without migrating or rewriting their games and indexes.
export function isReferenceDatabase(library?: Library): boolean {
  return !!library && (library.readOnly === true || library.count >= 10_000);
}

/** Browsing reference games must not change the user's chosen write target. */
export function workingDatabase(libraries: Library[], preferred: string, active: string): Library | undefined {
  const writable = libraries.filter((library) => !isReferenceDatabase(library));
  return writable.find((library) => library.id === preferred)
    || writable.find((library) => /^(work|working)( database)?$/i.test(library.name.trim()))
    || writable.find((library) => library.id === active)
    || writable.find((library) => library.name === "My games")
    || writable[0];
}

export function checkDatabaseWrite(library: Library | undefined, op: string, args: { id?: string; replaceReference?: boolean; allowReferenceMaintenance?: boolean }) {
  if (!isReferenceDatabase(library)) return;
  const maintenance = ["deleteGames", "restoreTrash", "purgeTrash", "mergeDuplicates", "maintenance"];
  if (library?.twic && !library.twic.complete && ["import", "save", "editHeaders", ...maintenance].includes(op))
    throw new Error("This TWIC reference database is still being imported. Save analysis in another database until the download finishes.");
  if (op === "import" && library!.count === 0) return; // Initial population only.
  if (op === "save" && args.id && args.replaceReference === true) return;
  if (maintenance.includes(op) && args.allowReferenceMaintenance === true) return;
  if (["import", "save", "editHeaders", ...maintenance].includes(op))
    throw new Error("This is a reference database. Save new games and analysis in another database. To change an existing game, use Replace game in reference database.");
}
