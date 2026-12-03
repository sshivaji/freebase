import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chess } from "chess.js";
import { lookupBook } from "./polyglot";
import { editBook } from "./book-edit-client";
import type { BookChange, BookEditProgress } from "./book-edit";
import type { SavedBook } from "./books";
import { Board } from "./Board";
import { FigurineMove } from "./FigurineMove";
import { errorText } from "./helpers";
import { useDialogFocus } from "./useDialogFocus";

export function BookEditDialog({ mode, file, source, books, fen, onCopy, onClose }: {
  mode: "edit" | "merge"; file: File; source: string; books: SavedBook[]; fen: string;
  onCopy: (file: File) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(file.name.replace(/\.bin$/i, "") + (mode === "edit" ? " edited" : " combined"));
  const [rows, setRows] = useState<{ uci: string; san: string; weight: string; original?: number; removed?: boolean }[]>([]);
  const [ready, setReady] = useState(mode === "merge"), [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]), [files, setFiles] = useState<File[]>([]);
  const [newMove, setNewMove] = useState(""), [busy, setBusy] = useState(false), [progress, setProgress] = useState<BookEditProgress>();
  const [scaled, setScaled] = useState(false);
  const task = useRef<ReturnType<typeof editBook> | null>(null), alive = useRef(true), saving = useRef(false);
  const legal = useMemo(() => new Chess(fen).moves({ verbose: true }), [fen]);
  function close() { if (saving.current) return; task.current?.cancel(); onClose(); }
  useDialogFocus("book-" + mode, close);
  useEffect(() => {
    alive.current = true;
    if (mode === "edit") lookupBook(file, fen).then((moves) => {
      if (alive.current) {
        const scale = Math.max(1, Math.max(...moves.map((m) => m.weight)) / 65535);
        setScaled(scale > 1);
        setRows(moves.map((m) => ({ uci: m.uci, san: m.san, weight: String(m.weight ? Math.max(1, Math.round(m.weight / scale)) : 0), original: m.weight })));
        setReady(true);
      }
    }).catch((e) => { if (alive.current) setError(errorText(e)); });
    return () => { alive.current = false; task.current?.cancel(); };
  }, []);
  const available = legal.filter((move) => !rows.some((row) => row.uci === move.lan));
  const changes: BookChange[] = rows.filter((row) => row.removed ? row.original !== undefined : Number(row.weight) !== row.original)
    .map((row) => ({ uci: row.uci, weight: row.removed ? null : Number(row.weight) }));
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const inputs = [file, ...books.filter((book) => selected.includes(book.id)).map((book) => book.file), ...files];
      task.current = editBook(mode === "edit" ? { mode, file, fen, changes } : { mode, files: inputs }, setProgress);
      const result = await task.current; task.current = null;
      if (!alive.current) return;
      saving.current = true;
      await onCopy(new File([result.blob], (name.trim().replace(/\.bin$/i, "") || "Opening book") + ".bin", { type: "application/octet-stream" }));
      saving.current = false; onClose();
    } catch (e) { if (alive.current) { saving.current = false; setError(errorText(e)); setBusy(false); setProgress(undefined); } }
  }
  return createPortal(<div className="fb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <section className="fb-dialog fb-book-edit" role="dialog" aria-modal="true" aria-labelledby="book-edit-title">
      <button className="fb-dialog-close" aria-label="Close book editor" onClick={close}>×</button>
      <h2 id="book-edit-title">{mode === "edit" ? "Edit book moves here" : "Combine opening books"}</h2>
      <p>{file.name} · Changes will be saved as a new book. Your existing books stay available.</p>
      <form onSubmit={submit}>
        <label>New book name<input required maxLength={150} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
        {mode === "edit" ? <>
          <div className="fb-book-edit-board"><Board fen={fen} orientation="white" disabled onMove={() => {}} /></div>
          <p>Set selection weights from 0 to 65,535. Zero keeps a move with no selection weight. Removing a move affects this position only.</p>
          {scaled && <p>This position contains repeated entries. Their combined weights have been scaled together to fit the edited copy.</p>}
          {!ready && !error && <p>Reading book moves…</p>}
          {!!rows.length && <table><thead><tr><th>Move</th><th>Weight</th><th /></tr></thead><tbody>
            {rows.map((row, i) => <tr key={row.uci} className={row.removed ? "fb-book-removed" : ""}>
              <td><FigurineMove san={row.san} /></td><td><input aria-label={`Weight for ${row.san}`} type="number" min="0" max="65535" step="1" required value={row.weight} disabled={busy || row.removed} onChange={(e) => setRows((all) => all.map((r, j) => j === i ? { ...r, weight: e.target.value } : r))} /></td>
              <td><button type="button" disabled={busy} aria-label={`${row.removed ? "Restore" : "Remove"} ${row.san}`} onClick={() => setRows((all) => all.map((r, j) => j === i ? { ...r, removed: !r.removed } : r))}>{row.removed ? "Restore" : "Remove"}</button></td>
            </tr>)}
          </tbody></table>}
          <div className="fb-actions"><select aria-label="Move to add to book" value={newMove} disabled={busy || !ready} onChange={(e) => setNewMove(e.target.value)}><option value="">Choose a legal move…</option>{available.map((move) => <option value={move.lan} key={move.lan}>{move.san}</option>)}</select>
            <button type="button" disabled={!newMove || busy} onClick={() => { const move = legal.find((m) => m.lan === newMove); if (move) setRows((all) => [...all, { uci: move.lan, san: move.san, weight: "1" }]); setNewMove(""); }}>Add move</button></div>
        </> : <>
          <p>The selected book is included. Add other books below. Matching move weights are added; very large weights are scaled together at each position. Engine learning values reset in the combined copy.</p>
          {books.filter((b) => b.id !== source).map((book) => <label className="fb-check" key={book.id}><input type="checkbox" checked={selected.includes(book.id)} disabled={busy} onChange={(e) => setSelected((all) => e.target.checked ? [...all, book.id] : all.filter((id) => id !== book.id))} />{book.name}</label>)}
          <label>Additional Polyglot files<input aria-label="Additional Polyglot files" type="file" accept=".bin" multiple disabled={busy} onChange={(e) => setFiles([...e.target.files || []])} /></label>
          {!!files.length && <p>{files.map((f) => f.name).join(", ")}</p>}
        </>}
        {error && <p role="alert" className="fb-error">{error}</p>}
        {busy && <p aria-live="polite"><progress value={progress?.completed || 0} max={progress?.total || 1} /> {saving.current ? "Saving new book…" : "Preparing new book…"}</p>}
        <div className="fb-actions"><button className="primary" disabled={!ready || busy || (mode === "edit" ? !changes.length : !selected.length && !files.length)}>Save new book</button>
          <button type="button" onClick={close}>{busy ? "Stop" : "Cancel"}</button></div>
      </form>
    </section>
  </div>, document.body);
}
