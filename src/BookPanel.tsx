import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lookupBook, type BookMove } from "./polyglot";
import { defaultBook, type BookManifest, type ReferenceBookMove } from "./default-book";
import { download as downloadFile, errorText } from "./helpers";
import { listBooks, saveBook, deleteBook, type SavedBook } from "./books";
import { CandidateMove } from "./EngineMove";
import { ChessDbBook } from "./ChessDbBook";
import { BookEditDialog } from "./BookEditDialog";

export function BookPanel({ fen, onMove, active = true, incoming, onBuild, onManage, disabled = false, orientation = "white" }: {
  fen: string; onMove: (uci: string) => void; active?: boolean; incoming?: File | null; onBuild?: () => void; onManage?: () => void; disabled?: boolean;
  orientation?: "white" | "black";
}) {
  const [books, setBooks] = useState<SavedBook[]>([]), [storageNote, setStorageNote] = useState("");
  const [editor, setEditor] = useState<"edit" | "merge" | null>(null);
  const selection = useRef(0);
  function remember(id: string) { try { localStorage.setItem("freebase.book", id); } catch {} }
  useEffect(() => {
    let live = true;
    const initial = selection.current;
    listBooks().then((all) => {
      if (!live) return;
      setBooks((previous) => [...new Map([...all, ...previous].map((b) => [b.id, b])).values()]);
      let saved: SavedBook | undefined;
      try { saved = all.find((b) => b.id === localStorage.getItem("freebase.book")); } catch {}
      if (initial === selection.current) {
        if (saved) { setSource(saved.id); setFile(saved.file); }
        else if (localStorage.getItem("freebase.book") === "chessdb") setSource("chessdb");
      }
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  async function openFile(selected: File) {
    if (!selected.size || selected.size % 16) { setStorageNote("Invalid Polyglot book: entries must be 16 bytes."); return; }
    const request = ++selection.current;
    setFile(selected); setSource("local"); remember("millionbase"); setStorageNote("Saving book on this device…");
    try {
      const saved = await saveBook(selected);
      setBooks((all) => [...all, saved]);
      if (request === selection.current) { setSource(saved.id); remember(saved.id); setStorageNote(""); }
    } catch { if (request === selection.current) setStorageNote("Book open for this visit. Browser storage could not save it; use Download book to keep a copy."); }
  }
  useEffect(() => { if (incoming) void openFile(incoming); }, [incoming]);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("millionbase");
  const [moves, setMoves] = useState<(BookMove | ReferenceBookMove)[]>([]);
  const [resultFen, setResultFen] = useState("");
  const [manifest, setManifest] = useState<BookManifest>();
  const [pending, setPending] = useState(false), [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const download = useSyncExternalStore(defaultBook.subscribe, defaultBook.getSnapshot);
  const isDefault = source === "millionbase", isOnline = source === "chessdb";
  useEffect(() => {
    // Let the workspace render first; download even when the book tab is hidden.
    const timer = window.setTimeout(() => { void defaultBook.preload().catch(() => {}); }, 600);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    // Hidden tabs share the background download but need no position decoding.
    if (!active || isOnline) return;
    const controller = new AbortController();
    setPending(true); setMoves([]); setResultFen(""); setError("");
    const load = async () => {
      if (isDefault) {
        const result = await defaultBook.lookup(fen, controller.signal);
        if (!controller.signal.aborted) { setManifest(result.manifest); setMoves(result.moves); }
      } else if (file) {
        const result = await lookupBook(file, fen);
        if (!controller.signal.aborted) setMoves(result);
      }
      if (!controller.signal.aborted) setResultFen(fen);
    };
    load().catch((e) => { if (!controller.signal.aborted) setError(errorText(e)); })
      .finally(() => { if (!controller.signal.aborted) setPending(false); });
    return () => controller.abort();
  }, [active, fen, file, isDefault, isOnline, retry]);
  const shown = resultFen === fen ? moves : [];
  const total = shown.reduce((sum, m) => sum + ("games" in m ? m.games : m.weight), 0);
  const number = (n: number) => n.toLocaleString();
  function retryBook() {
    if (isDefault) void defaultBook.preload(true).catch(() => {});
    setRetry((n) => n + 1);
  }
  const fetching = isDefault && ["idle", "loading", "downloading", "checking"].includes(download.phase);
  return (
    <div className="fb-book">
      <div className="fb-book-controls">
        <select aria-label="Opening book source" value={source} onChange={(e) => { const id = e.target.value; selection.current++; remember(id); setSource(id); setStorageNote(""); if (id !== "local") setFile(books.find((b) => b.id === id)?.file || null); }}>
          <option value="millionbase">MillionBase 3.45 · default</option>
          <option value="chessdb">ChessDB.cn · online</option>
          {source === "local" && file && <option value="local">{file.name} · this visit</option>}
          {books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <label className="fb-book-file">Open local book
          <input type="file" accept=".bin" aria-label="Open Polyglot book" onChange={(e) => {
            const selected = e.target.files?.[0];
            if (selected) void openFile(selected);
            e.target.value = "";
          }} />
        </label>
      </div>
      {isOnline ? <ChessDbBook fen={fen} active={active} disabled={disabled} orientation={orientation} onMove={onMove}/> : <>
      {storageNote && <p className="fb-muted" aria-live="polite">{storageNote}</p>}
      <div className="fb-book-actions">
        {onBuild && <button onClick={onBuild} disabled={disabled}>Create book from games…</button>}
        {!isDefault && file && <button onClick={() => downloadFile(file, file.name)}>Download book</button>}
        {!isDefault && file && <details className="fb-menu"><summary>Book actions</summary><div>
          <button disabled={disabled} onClick={() => { onManage?.(); setEditor("edit"); }}>Edit moves here…</button>
          <button disabled={disabled} onClick={() => { onManage?.(); setEditor("merge"); }}>Combine with another book…</button>
        </div></details>}
        {!isDefault && source !== "local" && <button onClick={async () => {
          if (!window.confirm("Remove this opening book from this browser? Your original file is unchanged.")) return;
          const request = ++selection.current, id = source;
          try {
            await deleteBook(id); setBooks((all) => all.filter((b) => b.id !== id));
            if (request === selection.current) { setSource("millionbase"); remember("millionbase"); setFile(null); }
          }
          catch (e) { setError(errorText(e)); }
        }}>Remove book</button>}
      </div>
      {editor && file && <BookEditDialog mode={editor} file={file} source={source} books={books} fen={fen} onCopy={openFile} onClose={() => setEditor(null)} />}
      {fetching && <div className="fb-actions fb-book-progress">
        <progress aria-label="Book download" value={download.received} max={download.total || 1} />
        <span aria-live="polite">{download.phase === "downloading"
          ? `Downloading MillionBase… ${(download.received / 1e6).toFixed(1)} / ${(download.total / 1e6).toFixed(1)} MB`
          : download.phase === "checking" ? "Checking and saving MillionBase…" : "Preparing MillionBase…"}</span>
        <button onClick={() => defaultBook.stop()}>Stop download</button>
      </div>}
      <p className="fb-muted" aria-live="polite">
        {isDefault && download.phase === "stopped" ? "Book download stopped." : fetching ? "You can keep using the board while the book downloads." : pending ? "Loading book moves…" : error ? "Book unavailable" :
          isDefault ? `${number(total)} games with book continuations` : "Local Polyglot book"}
      </p>
      {isDefault && download.phase === "stopped" ? <button onClick={retryBook}>Retry download</button> :
        error && !fetching && <p role="alert" className="fb-error">{error} <button onClick={retryBook}>Retry</button></p>}
      {!pending && !error && resultFen === fen && <>
        {!!shown.length && <table className={isDefault ? "fb-book-reference" : ""}>
          <thead><tr><th>Move</th><th>{isDefault ? "Games" : "Weight"}</th><th>Frequency</th>
            {isDefault && <><th>White score</th><th>White / Draw / Black</th></>}
          </tr></thead>
          <tbody>{shown.map((m) => <tr key={m.uci}>
            <td><CandidateMove fen={fen} uci={m.uci} san={m.san} orientation={orientation} onClick={() => onMove(m.uci)} /></td>
            <td>{number("games" in m ? m.games : m.weight)}</td>
            <td>{(m.probability * 100).toFixed(1)}%</td>
            {"games" in m && <>
              <td title="White wins plus half the draws">{m.games ? ((m.white + m.draws / 2) / m.games * 100).toFixed(1) : "—"}%</td>
              <td><div className="fb-wdl" aria-label={`${number(m.white)} White wins, ${number(m.draws)} draws, ${number(m.black)} Black wins`}
                title={`${number(m.white)} White wins · ${number(m.draws)} draws · ${number(m.black)} Black wins`}>
                <span style={{ flex: m.white || 0.01 }}>{(m.white / m.games * 100).toFixed(0)}%</span>
                <span style={{ flex: m.draws || 0.01 }}>{(m.draws / m.games * 100).toFixed(0)}%</span>
                <span style={{ flex: m.black || 0.01 }}>{(m.black / m.games * 100).toFixed(0)}%</span>
              </div></td>
            </>}
          </tr>)}</tbody>
        </table>}
        {!shown.length && <p className="fb-empty">{isDefault
          ? "No moves in this book for this position. Try Database tree for your imported games, or Engine for analysis."
          : "This position has no entries in the selected book."}</p>}
      </>}
      {isDefault ? <details className="fb-book-about">
        <summary>About this book</summary>
        <p>MillionBase games collected by Ed Schröder; opening book by Nguyen Pham (OOBS).</p>
        <p>Openings through move 15, using the source's 2000+ Elo filter and moves seen in at least three games.
          Frequencies are among the book's retained moves. Historical game results are not engine evaluations.</p>
        {manifest && <p>{number(manifest.positions)} positions · {number(manifest.moves)} moves.
          The 30.6 MB book downloads automatically in the background.</p>}
        {download.phase === "ready" && <p>{download.saved
          ? "Complete book saved on this device. Future visits use the cached copy."
          : "Book ready for this visit. Browser storage is unavailable; it will download again next time."}</p>}
        <p><a href="https://github.com/nguyenpham/oobs/tree/c22b70ac914c2d4bfce387b03761b2c656e20152" target="_blank" rel="noreferrer">Source and attribution</a>
          {" · "}<a href={new URL("LICENSE.txt", defaultBook.base).href} target="_blank" rel="noreferrer">MIT license</a></p>
      </details> : <p className="fb-muted">Book weights describe move selection, not winning percentages.</p>}
      </>}
    </div>
  );
}
