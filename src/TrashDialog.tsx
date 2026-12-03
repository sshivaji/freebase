import { useEffect, useRef, useState } from "react";
import type { DatabaseClient, Progress } from "./database";
import type { Library } from "./model";
import type { TrashSummary } from "./maintenance";
import { isReferenceDatabase } from "./database-policy";

export function TrashDialog({ database, library, onChange, onBusy }: {
  database: DatabaseClient; library: Library; onChange: () => Promise<void>; onBusy: (busy: boolean) => void;
}) {
  const [rows, setRows] = useState<TrashSummary[]>([]), [count, setCount] = useState(0), [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<Progress>(), [allow, setAllow] = useState(false);
  const cancel = useRef<() => void>();
  const load = async () => {
    const result = await database.request("trash", { db: library.id, offset, limit: 25 });
    setRows(result.rows); setCount(result.count);
    if (!result.rows.length && offset) setOffset(Math.max(0, offset - 25));
  };
  useEffect(() => { void load().catch((e) => setError(String(e))); }, [library.id, offset]);
  useEffect(() => () => { cancel.current?.(); onBusy(false); }, []);
  const change = async (entry: TrashSummary, op: "restoreTrash" | "purgeTrash", keepReplacement = false) => {
    if (op === "purgeTrash" && !window.confirm(`Permanently delete ${entry.count} original games from Trash? This cannot be undone.`)) return;
    setBusy(true); onBusy(true); setError(""); setNotice("");
    try {
      const task = database.request(op, { db: library.id, ids: [entry.id], keepReplacement, allowReferenceMaintenance: allow }, setProgress);
      cancel.current = task.cancel;
      const result = await task;
      setNotice(`${result.changed} games ${op === "purgeTrash" ? "permanently deleted" : "restored"}.`);
      await onChange(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { cancel.current = undefined; setBusy(false); onBusy(false); setProgress(undefined); }
  };
  const locked = busy || (isReferenceDatabase(library) && !allow);
  return <>
    <h2>Trash · {library.name}</h2>
    <p>Deleted games retain their moves, annotations and headers here. They are excluded from searches, statistics and exports.</p>
    {isReferenceDatabase(library) && <label><input type="checkbox" checked={allow} disabled={busy} onChange={(e) => setAllow(e.target.checked)} />Allow changes to this reference database</label>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{progress?.message || "Updating Trash…"} <button onClick={() => cancel.current?.()}>Stop</button></p>}
    {!rows.length && <p>Trash is empty.</p>}
    {rows.map((entry) => <div className="fb-maintenance-card" key={entry.id}>
      <strong>{entry.kind === "merge" ? `${entry.count} originals from a duplicate merge` : entry.titles[0]}</strong>
      <p className="fb-muted">{new Date(entry.deletedAt).toLocaleString()}{entry.kind === "merge" && ` · ${entry.titles.join("; ")}`}</p>
      <div className="fb-actions">
        <button disabled={locked} onClick={() => void change(entry, "restoreTrash")}>{entry.kind === "merge" ? "Undo merge" : "Restore game"}</button>
        {entry.kind === "merge" && <button disabled={locked} onClick={() => void change(entry, "restoreTrash", true)}>Restore originals, keep merged game</button>}
        <button disabled={locked} onClick={() => void change(entry, "purgeTrash")}>Delete permanently…</button>
      </div>
    </div>)}
    <div className="fb-actions"><span>{count} Trash entries</span>
      <button disabled={busy || !offset} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous entries</button>
      <button disabled={busy || offset + 25 >= count} onClick={() => setOffset(offset + 25)}>Next entries</button>
    </div>
  </>;
}
