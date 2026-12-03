import { useEffect, useState } from "react";
import { parseScoutQuery } from "./scout-query";
import type { Search } from "./model";
import { gameColumns, type GameSort } from "./game-sort";

interface SavedSearch { name: string; search: Search; sort?: GameSort }
const key = "freebase.saved-searches.v1";
function read(): SavedSearch[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 100).flatMap((item) => {
      if (!item || typeof item.name !== "string" || !item.name.trim() || typeof item.search !== "object" || !item.search) return [];
      const search: Search = {};
      for (const field of ["headerText", "white", "black", "event", "site", "round", "annotator", "source", "result", "eco", "from", "to", "position", "material", "pawns"] as const)
        if (typeof item.search[field] === "string") search[field] = item.search[field].slice(0, 1000);
      if (typeof item.search.rating === "number" && Number.isFinite(item.search.rating) && item.search.rating > 0) search.rating = item.search.rating;
      if (item.search.annotated === true) search.annotated = true;
      if (item.search.eventExact === true) search.eventExact = true;
      for (const field of ["whiteMin", "whiteMax", "blackMin", "blackMax", "minMoves", "maxMoves"] as const)
        if (typeof item.search[field] === "number" && Number.isFinite(item.search[field]) && item.search[field] >= 0) search[field] = item.search[field];
      if (item.search.ignoreColors === true) search.ignoreColors = true;
      if (item.search.exactPlayers === true) search.exactPlayers = true;
      if (Array.isArray(item.search.playerNames)) {
        search.playerNames = item.search.playerNames.filter((name: unknown) => typeof name === "string" && name.trim()).slice(0, 20).map((name: string) => name.slice(0, 200));
        if (["white", "black", "both"].includes(item.search.playerColor)) search.playerColor = item.search.playerColor;
      }
      for (const field of ["yearFrom", "yearTo"] as const)
        if (Number.isInteger(item.search[field]) && item.search[field] >= 0 && item.search[field] <= 9999) search[field] = item.search[field];
      if (typeof item.search.ecoGroup === "string" && /^(?:[A-E]\d{2}|Unclassified)$/.test(item.search.ecoGroup)) search.ecoGroup = item.search.ecoGroup;
      if (Array.isArray(item.search.openingCodes)) search.openingCodes = item.search.openingCodes.filter((code: unknown) => typeof code === "string" && /^(?:[A-E]\d{2}|Unclassified)$/.test(code)).slice(0, 501);
      if (typeof item.search.scout === "string") {
        try { search.scout = JSON.stringify(parseScoutQuery(item.search.scout)); } catch { return []; }
      }
      const sort = item.sort && gameColumns.some((c) => c.key === item.sort.column) && ["asc", "desc"].includes(item.sort.direction) ? item.sort as GameSort : undefined;
      return [{ name: item.name.slice(0, 100), search, sort }];
    });
  } catch { return []; }
}
export function SavedSearches({ search, sort, onLoad }: { search: Search; sort?: GameSort; onLoad: (search: Search, sort?: GameSort) => void }) {
  const [saved, setSaved] = useState(read), [name, setName] = useState(""), [selected, setSelected] = useState(""), [message, setMessage] = useState("");
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === key) setSaved(read()); };
    window.addEventListener("storage", changed); return () => window.removeEventListener("storage", changed);
  }, []);
  const matching = saved.find((s) => s.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  function write(next: SavedSearch[]) {
    try { localStorage.setItem(key, JSON.stringify(next)); setSaved(next); return true; }
    catch { setMessage("The browser could not save this search. Your active filters still work."); return false; }
  }
  return <details className="fb-saved-searches">
    <summary>Saved searches{saved.length ? ` · ${saved.length}` : ""}</summary>
    <div className="fb-saved-search-controls">
      <label>Saved search<select aria-label="Saved search" value={selected} onChange={(e) => { setSelected(e.target.value); setMessage(""); }}>
        <option value="">Choose a search</option>{saved.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select></label>
      <button disabled={!saved.some((s) => s.name === selected)} onClick={() => {
        const preset = saved.find((s) => s.name === selected); if (!preset) return;
        onLoad({ ...preset.search }, preset.sort && { ...preset.sort }); setMessage(`Loaded “${preset.name}” for this database.`);
      }}>Load search</button>
      <button disabled={!selected} onClick={() => { if (write(read().filter((s) => s.name !== selected))) { setSelected(""); setMessage("Saved search removed."); } }}>Delete saved search</button>
      <label>Search name<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shulman, newest first" /></label>
      <button disabled={!name.trim()} onClick={() => {
        const current = read(), value = name.trim(), next = current.filter((s) => s.name.toLocaleLowerCase() !== value.toLocaleLowerCase());
        if (next.length >= 100) { setMessage("Remove an old search before saving another. Up to 100 searches can be kept."); return; }
        next.push({ name: value, search, sort });
        if (write(next)) { setSelected(value); setMessage(`Saved “${value}”, including its filters and sort order.`); }
      }}>{matching ? "Replace saved search" : "Save current search"}</button>
    </div>
    <small className="fb-muted">Saved on this device. Load a search in any database; it replaces the current filters and sort order.</small>
    {message && <p aria-live="polite">{message}</p>}
  </details>;
}
