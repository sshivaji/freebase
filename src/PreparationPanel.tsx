import { useEffect, useMemo, useRef, useState } from "react";
import { DatabaseClient } from "./database";
import { PlayerPicker } from "./PlayerPicker";
import type { Library, Search } from "./model";
import { loadOpenings } from "./openings";
import { gameYear, playerNames } from "./report-filters";
import { finishedGames, frequencyPercent, preparationDrilldown, preparationFamilies, scorePercent, type Period, type PreparationReport, type PreparationRow, type ScoreCount } from "./preparation";

interface Settings {
  mode: "player" | "opening";
  player: string;
  aliases: string;
  color: "white" | "black" | "both";
  from: string;
  to: string;
  split: string;
  minRating: string;
  maxRating: string;
  reference: string;
  position: string;
}
const storageKey = "freebase.preparation.v1";
function savedSettings(): Settings {
  const defaults: Settings = { mode: "player", player: "", aliases: "", color: "both", from: "", to: "", split: String(new Date().getFullYear() - 3), minRating: "", maxRating: "", reference: "", position: "" };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!saved || typeof saved !== "object") return defaults;
    // Do not restore a board restriction invisibly on a new visit.
    for (const key of Object.keys(defaults) as (keyof Settings)[])
      if (key !== "position" && typeof saved[key] === "string") Object.assign(defaults, { [key]: saved[key] });
    if (!["player", "opening"].includes(defaults.mode)) defaults.mode = "player";
    if (!["white", "black", "both"].includes(defaults.color)) defaults.color = "both";
  } catch { /* Settings are optional. */ }
  return defaults;
}
const percent = (value: number | undefined) => value === undefined ? "—" : `${value.toFixed(1)}%`;
const scoreTitle = (count: ScoreCount) => `${count.wins} wins, ${count.draws} draws, ${count.losses} losses; ${count.unfinished} unfinished`;
interface BuiltReport { report: PreparationReport; reference?: PreparationReport; search: Search; split: number; settings: string; revision: number; player: string; referenceName: string }

export function PreparationPanel({ client, library, libraries, fen, revision, seed, onSearch, onExplore, onGame }: {
  client: DatabaseClient; library: Library; libraries: Library[]; fen: string; revision: number;
  seed?: { name: string; token: number };
  onSearch: (search: Search) => void;
  onExplore: (search: Search) => void;
  onGame: (id: string) => void;
}) {
  const [settings, setSettings] = useState(savedSettings), [built, setBuilt] = useState<BuiltReport>();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [order, setOrder] = useState("games"), [offset, setOffset] = useState(0);
  const [grouping, setGrouping] = useState("families");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const request = useRef(0), cancel = useRef<() => void>();
  const update = (change: Partial<Settings>) => setSettings((s) => ({ ...s, ...change }));
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Optional settings. */ }
  }, [settings]);
  useEffect(() => { if (seed) update({ mode: "player", player: seed.name, aliases: "" }); }, [seed]);
  useEffect(() => () => { request.current++; cancel.current?.(); }, []);
  useEffect(() => {
    let live = true;
    void loadOpenings().then((index) => {
      const labels: Record<string, string> = {};
      for (const opening of index.values()) if (!labels[opening.eco] || opening.name.length < labels[opening.eco].length) labels[opening.eco] = opening.name;
      if (live) setNames(labels);
    }).catch(() => { /* ECO codes still work offline if names have not been cached. */ });
    return () => { live = false; };
  }, []);
  const signature = JSON.stringify(settings);
  const stale = Boolean(built && (built.settings !== signature || built.revision !== revision));
  async function build() {
    cancel.current?.();
    const token = ++request.current;
    setError(""); setMessage("Finding openings in the selected games…"); setBusy(true);
    try {
      const number = (text: string, label: string, min: number, max: number) => {
        if (!text.trim()) return undefined;
        const value = Number(text);
        if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label} must be between ${min} and ${max}.`);
        return value;
      };
      const split = number(settings.split, "Comparison year", 2, 9999);
      if (!split) throw new Error("Choose a comparison year.");
      const identities = playerNames([settings.player, ...settings.aliases.split("\n")]);
      if (settings.mode === "player" && (!settings.player.trim() || identities.includes("?"))) throw new Error("Choose a named player, using the spelling in the database.");
      if (identities.length > 20) throw new Error("Use at most 20 explicitly reviewed player names.");
      const search: Search = {
        ...(settings.mode === "player" ? { playerNames: identities, playerColor: settings.color } : {}),
        yearFrom: number(settings.from, "Start year", 1, 9999), yearTo: number(settings.to, "End year", 1, 9999),
        whiteMin: number(settings.minRating, "Minimum rating", 1, 4000), blackMin: number(settings.minRating, "Minimum rating", 1, 4000),
        whiteMax: number(settings.maxRating, "Maximum rating", 1, 4000), blackMax: number(settings.maxRating, "Maximum rating", 1, 4000),
        ...(settings.position ? { position: settings.position } : {}),
      };
      if ((search.whiteMin ?? 0) > (search.whiteMax ?? 4000)) throw new Error("The minimum rating must not exceed the maximum.");
      const selectedReference = libraries.find((l) => l.id === settings.reference);
      if (settings.reference && !selectedReference) throw new Error("Select an available reference database.");
      const task = client.request<PreparationReport>("preparation", { db: library.id, search, splitYear: split }, (p) => { if (request.current === token) setMessage(p.message); });
      const reference = selectedReference ? client.request<PreparationReport>("preparation", {
        db: selectedReference.id, search: { ...search, playerNames: undefined, playerColor: undefined }, splitYear: split,
      }) : undefined;
      cancel.current = () => { task.cancel(); reference?.cancel(); };
      const [report, comparison] = await Promise.all([task, reference]);
      if (request.current !== token) return;
      setBuilt({ report, reference: comparison, search, split, settings: signature, revision, player: settings.mode === "player" ? settings.player.trim() : "", referenceName: selectedReference?.name || "" });
      setOffset(0); setMessage(""); setOptionsOpen(false);
    } catch (e) {
      cancel.current?.();
      if (request.current === token) { setError(e instanceof Error ? e.message : String(e)); setMessage(""); }
    } finally { if (request.current === token) { setBusy(false); cancel.current = undefined; } }
  }
  const rows = useMemo(() => {
    if (!built) return [];
    const change = (row: PreparationRow) => (frequencyPercent(row.periods.recent, built.report.totals[row.color].recent) ?? 0) - (frequencyPercent(row.periods.earlier, built.report.totals[row.color].earlier) ?? 0);
    const selected = grouping === "families" ? preparationFamilies(built.report.rows, names) : built.report.rows.slice();
    return selected.sort((a, b) => order === "eco" ? a.eco.localeCompare(b.eco) : order === "recent" ? b.periods.recent.games - a.periods.recent.games : order === "change" ? change(b) - change(a) : b.periods.all.games - a.periods.all.games);
  }, [built, order, grouping, names]);
  const referenceFamilies = useMemo(() => built?.reference ? preparationFamilies(built.reference.rows, names) : [], [built, names]);
  const searchFor = (row?: PreparationRow, period: Period = "all") => preparationDrilldown(built!.search, built!.split, row, period);
  return <div className="fb-preparation">
    <div className="fb-section-head"><strong>Player & opening preparation</strong><small>{library.name}</small></div>
    <form onSubmit={(e) => { e.preventDefault(); void build(); }}>
      <fieldset disabled={busy}>
        <div className="fb-prep-controls">
          <label>Report<select aria-label="Report" value={settings.mode} onChange={(e) => update({ mode: e.target.value as Settings["mode"] })}><option value="player">Player repertoire</option><option value="opening">Opening history</option></select></label>
          {settings.mode === "player" && <><PlayerPicker client={client} database={library.id} revision={revision} value={settings.player} onChange={(player) => update({ player, aliases: player === settings.player ? settings.aliases : "" })}/>
            <label>Color<select aria-label="Color" value={settings.color} onChange={(e) => update({ color: e.target.value as Settings["color"] })}><option value="both">White and Black</option><option value="white">White</option><option value="black">Black</option></select></label></>}
          <label>Compare from year<input type="number" min="2" max="9999" required value={settings.split} onChange={(e) => update({ split: e.target.value })}/></label>
        </div>
        <details className="fb-prep-options" open={optionsOpen} onToggle={(e) => setOptionsOpen(e.currentTarget.open)}><summary>Dates, ratings, reference database{settings.mode === "player" ? " & name aliases" : ""}</summary>
          <div className="fb-prep-controls">
            <label>From year<input type="number" min="1" max="9999" placeholder="Any" value={settings.from} onChange={(e) => update({ from: e.target.value })}/></label>
            <label>Through year<input type="number" min="1" max="9999" placeholder="Any" value={settings.to} onChange={(e) => update({ to: e.target.value })}/></label>
            <label>Both players: minimum Elo<input type="number" min="1" max="4000" placeholder="Any" value={settings.minRating} onChange={(e) => update({ minRating: e.target.value })}/></label>
            <label>Both players: maximum Elo<input type="number" min="1" max="4000" placeholder="Any" value={settings.maxRating} onChange={(e) => update({ maxRating: e.target.value })}/></label>
            <label>Reference database<select aria-label="Reference database" value={settings.reference} onChange={(e) => update({ reference: e.target.value })}><option value="">No comparison</option>{libraries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          </div>
          {settings.mode === "player" && <label className="fb-prep-aliases">Other names for this player<textarea aria-label="Other names for this player" rows={2} placeholder="One exact spelling per line" value={settings.aliases} onChange={(e) => update({ aliases: e.target.value })}/><small>Only add names you have checked belong to this player. Games keep their original headers.</small></label>}
        </details>
        <div className="fb-prep-scope"><label><input type="checkbox" checked={!!settings.position} onChange={(e) => update({ position: e.target.checked ? fen : "" })}/>Only games reaching this position</label>{settings.position && <button type="button" onClick={() => update({ position: fen })}>Use displayed position</button>}</div>
        <button className="primary" type="submit">{built ? "Refresh preparation" : "Build preparation"}</button>
      </fieldset>
    </form>
    {busy && <div role="status" className="fb-prep-progress">{message}<button onClick={() => { request.current++; cancel.current?.(); cancel.current = undefined; setBusy(false); setMessage(""); }}>Stop preparation</button></div>}
    {error && <p role="alert">{error}</p>}
    {!built && !busy && !error && <p className="fb-muted">Start typing a player's name and choose a match above, or use Prepare in the Players tab. Then build their opening report to replay games and explore their replies.</p>}
    {built && <div className="fb-prep-report" aria-label="Preparation report">
      {stale && <p className="fb-prep-stale">Settings or database changed. Refresh preparation to update these results.</p>}
      <div className="fb-prep-summary"><strong>{built.player || "Opening history"} · {built.report.games.toLocaleString()} games</strong>
        <span>{built.player ? "Scores are from the selected player's side, shown separately by color." : "Scores are from White's perspective."}</span>
        {!!built.report.inferred && <small>{built.report.inferred.toLocaleString()} games identified from their moves because their ECO tags were missing or invalid.</small>}
        <div className="fb-prep-actions"><button disabled={stale || busy || !built.report.games} onClick={() => onSearch(searchFor())}>Show all report games</button><button disabled={stale || busy || !built.report.games} onClick={() => onExplore(searchFor())}>Explore moves on board</button></div>
      </div>
      {!built.report.games && <p>No matching games. Check the exact player spelling and the selected dates, ratings or position.</p>}
      {!!built.report.games && <>
        <div className="fb-prep-controls"><label>Show<select aria-label="Opening detail" value={grouping} onChange={(e) => { setGrouping(e.target.value); setOffset(0); }}><option value="families">Common openings</option><option value="eco">ECO variations</option></select></label><label>Sort openings<select aria-label="Sort openings" value={order} onChange={(e) => { setOrder(e.target.value); setOffset(0); }}><option value="games">Most played</option><option value="recent">Most played recently</option><option value="change">Largest increase in share</option><option value="eco">ECO</option></select></label><small>Before {built.split} → {built.split} onward</small></div>
        <div className="fb-prep-table-scroll"><table><thead><tr><th>Opening</th><th>Games / share</th><th>Score</th><th>Before {built.split}</th><th>{built.split} onward</th>{built.reference && <th>Reference share</th>}<th>Replay</th></tr></thead><tbody>{rows.slice(offset, offset + 20).map((row) => {
          const total = built.report.totals[row.color], stats = row.periods.all;
          const label = row.codes ? row.name : (names[row.eco] || row.name || row.eco).split(":")[0];
          const codes = row.codes || [row.eco];
          const referenceGames = row.codes ? referenceFamilies.find((r) => r.name === row.name)?.periods.all.games || 0
            : built.reference?.rows.find((r) => r.eco === row.eco)?.periods.all.games || 0;
          const referenceTotal = built.reference?.totals.white.all;
          const periodButton = (period: "earlier" | "recent") => <button disabled={stale || busy || !row.periods[period].games} title={scoreTitle(row.periods[period])} onClick={() => onSearch(searchFor(row, period))}>{row.periods[period].games.toLocaleString()}<small>{percent(frequencyPercent(row.periods[period], total[period]))} share</small><small>{percent(scorePercent(row.periods[period]))} score</small></button>;
          return <tr key={row.color + row.eco}>
            <th><button disabled={stale || busy} onClick={() => onSearch(searchFor(row))}>{built.player && <small>{row.color === "white" ? "White" : "Black"}</small>}<span>{label}</span><small title={codes.join(", ")}>{codes.length > 1 ? `${codes.length} ECO variations` : label !== row.eco ? row.eco : ""}</small></button></th>
            <td><button disabled={stale || busy} onClick={() => onSearch(searchFor(row))}>{stats.games.toLocaleString()}<small>{percent(frequencyPercent(stats, total.all))}</small></button></td>
            <td title={scoreTitle(stats)}>{percent(scorePercent(stats))}<small>{stats.wins} / {stats.draws} / {stats.losses}{stats.unfinished ? ` · ${stats.unfinished}*` : ""}</small></td>
            <td>{periodButton("earlier")}</td><td>{periodButton("recent")}</td>
            {built.reference && <td title={`${built.referenceName}; all players, same dates, ratings and position`}>
              {referenceTotal?.games ? percent(referenceGames * 100 / referenceTotal.games) : "—"}<small>{referenceGames.toLocaleString()} games</small>
            </td>}
            <td><button disabled={stale || busy || !row.latest} title={row.latest ? `${row.latest.white} — ${row.latest.black} · ${row.latest.date || "Unknown date"} · ${row.latest.result}` : ""} onClick={() => row.latest && onGame(row.latest.id)}>{row.latest && gameYear(row.latest.date) ? "Latest game" : "Example game"}</button></td>
          </tr>;
        })}</tbody></table></div>
        {rows.length > 20 && <div className="fb-statistics-paging"><button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 20))}>Previous openings</button><span>{offset + 1}–{Math.min(offset + 20, rows.length)} of {rows.length}</span><button disabled={offset + 20 >= rows.length} onClick={() => setOffset(offset + 20)}>Next openings</button></div>}
        <details className="fb-prep-notes"><summary>How to read this report</summary>
          <p>Share is the percentage of games in that color and period. Score is wins plus half the draws, divided by completed games; W / D / L is shown below it. * means unfinished. A small sample is not an engine evaluation.</p>
          <p>Opening groups use valid ECO tags when available. Otherwise, the most specific named position in the game's main line identifies the opening, including transpositions. Annotation variations do not change the opening. Games starting from a custom position or without a recognized opening remain unclassified. Original game headers are unchanged.</p>
          <p>Each stored game counts once; run duplicate review first if your database contains copies.</p>
          <p>{built.report.totals.white.undated.games + built.report.totals.black.undated.games} games with unknown years are included in the overall totals but excluded from both time periods. A year with an unknown month or day still belongs to its year. Date and Elo limits exclude unknown values.</p>
          {built.reference && <p>Reference: {built.referenceName} · {built.reference.games.toLocaleString()} games. Uses all players with the same date, rating and position limits.</p>}
          <p>{finishedGames(built.report.totals.white.all) + finishedGames(built.report.totals.black.all)} completed games in this report.</p>
        </details>
      </>}
    </div>}
  </div>;
}
