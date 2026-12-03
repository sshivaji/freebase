import { useState } from "react";
import { editableHeaders, validateHeaderChange, type HeaderChange } from "./header-edit";

export type HeaderEditScope = "selection" | "filter" | "all";
export function HeaderEditDialog({ selected, filtered, total, onApply }: {
  selected: number; filtered: number; total: number;
  onApply: (scope: HeaderEditScope, change: HeaderChange) => void;
}) {
  const [scope, setScope] = useState<HeaderEditScope>(selected ? "selection" : "filter");
  const [field, setField] = useState<string>("Event"), [value, setValue] = useState("");
  const [remove, setRemove] = useState(false), [error, setError] = useState("");
  const count = scope === "selection" ? selected : scope === "filter" ? filtered : total;
  const games = count === 1 ? "game" : "games";
  return <form onSubmit={(event) => {
    event.preventDefault();
    try { onApply(scope, validateHeaderChange({ field, value: remove ? "" : value })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }}>
    <h2>Edit game headers</h2>
    <p>Change one field across saved games. Moves, variations and comments are kept.</p>
    <div className="fb-filters">
      <label>Games to update<select aria-label="Games to update" value={scope} onChange={(e) => setScope(e.target.value as HeaderEditScope)}>
        <option value="selection" disabled={!selected}>{selected.toLocaleString()} selected games</option>
        <option value="filter">{filtered.toLocaleString()} filtered games</option>
        <option value="all">All {total.toLocaleString()} games</option>
      </select></label>
      <label>Field<select aria-label="Field" value={field} onChange={(e) => { setField(e.target.value); setError(""); }}>
        {editableHeaders.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>Change<select aria-label="Change" value={remove ? "remove" : "set"} onChange={(e) => setRemove(e.target.value === "remove")}>
        <option value="set">Set value</option><option value="remove">Clear field</option>
      </select></label>
      {!remove && <label>New value<input value={value} maxLength={1024} onChange={(e) => { setValue(e.target.value); setError(""); }} placeholder={field === "Date" ? "2026.10.13" : field === "ECO" ? "B12" : ""} /></label>}
    </div>
    <p>{remove ? `Clear ${field}` : `Set ${field} to “${value.trim()}”`} in {count.toLocaleString()} saved {games}. This changes the database directly; export a PGN copy first if you need to undo it later.</p>
    <p className="fb-muted">Stopping keeps completed batches. An unsaved game in the editor stays unchanged. Required PGN fields use “?” when cleared.</p>
    {error && <p role="alert">{error}</p>}
    <button className="primary" type="submit" disabled={!count || (!remove && !value.trim())}>Update {count.toLocaleString()} {games}</button>
  </form>;
}
