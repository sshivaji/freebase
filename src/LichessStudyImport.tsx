import { useEffect, useRef, useState } from "react";
import { errorText } from "./helpers";
import { downloadLichessStudy, listLichessStudies, StudyRateLimit, StudySignInRequired, studySource, type LichessStudy } from "./lichess-studies";
import { connectStudyAccount, type StudyAccount } from "./lichess-study-auth";

export interface SavedStudy {
  id: string;
  name: string;
  chapters: number;
  report?: { rejectedCount: number; rejected: { game: number; error: string; pgn: string }[] };
}

type Directory = { username: string } | { shared: true };
type StudyRef = { id: string; name?: string };
type Row = StudyRef & { saved?: SavedStudy; error?: string };
type Source = Directory | { rows: Row[] };

function readSource(input: string): Source {
  const entries = input.trim().split(/[\s,]+/).filter(Boolean).map(studySource);
  if (entries.length === 1 && "username" in entries[0]) return entries[0];
  const studies = new Map<string, StudyRef>();
  for (const entry of entries) {
    if (!("id" in entry)) throw new Error("Search one username or paste a list of study links.");
    studies.set(entry.id, entry);
  }
  if (!studies.size) throw new Error("Enter a username or paste a study link.");
  return { rows: [...studies.values()] };
}

interface Props {
  onImport: (name: string, file: File, signal: AbortSignal) => Promise<SavedStudy>;
  onOpen: (study: SavedStudy) => void;
  account?: StudyAccount;
  setAccount: (account?: StudyAccount) => void;
}

export function LichessStudyImport({ onImport, onOpen, account, setAccount }: Props) {
  const [input, setInput] = useState("");
  const [catalog, setCatalog] = useState<{ label: string; studies: LichessStudy[] }>();
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [batch, setBatch] = useState<Row[]>();
  const [activeId, setActiveId] = useState("");
  const [resume, setResume] = useState<Source>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const pending = useRef<AbortController>();
  useEffect(() => () => pending.current?.abort(), []);

  async function run(source?: Source | "connect") {
    if (pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    let request = source === "connect" ? resume : source;
    setError("");
    try {
      let token = account?.token || "";
      if (source === "connect") {
        setStatus("Waiting for Lichess sign-in…");
        const connected = await connectStudyAccount(signal);
        signal.throwIfAborted();
        setAccount(connected);
        token = connected.token;
        request ??= input.trim() ? readSource(input) : { username: connected.username };
      }
      setResume(undefined);
      request ??= readSource(input);
      if (!("rows" in request)) {
        setStatus("Finding studies…");
        const studies = await listLichessStudies(request, token, signal);
        signal.throwIfAborted();
        setCatalog({ label: "username" in request ? "by @" + request.username : "shared with me", studies });
        setFilter("");
        setSelected([]);
        return;
      }
      const rows = request.rows.map(row => ({ ...row }));
      setBatch([...rows]);
      for (const [index, row] of rows.entries()) {
        if (row.saved) continue;
        signal.throwIfAborted();
        const count = (index + 1) + " of " + rows.length;
        setActiveId(row.id);
        delete row.error;
        setStatus(count + " · Downloading chapters…");
        try {
          const { name, file } = await downloadLichessStudy(row.id, token, signal, row.name);
          signal.throwIfAborted();
          row.name = name;
          setBatch([...rows]);
          setStatus(count + " · Saving " + name + "…");
          row.saved = await onImport(name, file, signal);
        } catch (cause) {
          if (signal.aborted) throw cause;
          if (cause instanceof StudySignInRequired || cause instanceof StudyRateLimit) {
            request = { rows };
            throw cause;
          }
          row.error = errorText(cause);
        }
        setBatch([...rows]);
      }
      if (rows.length === 1 && rows[0].saved && !signal.aborted) onOpen(rows[0].saved);
    } catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof StudySignInRequired) {
        setAccount(undefined);
        setResume(request);
      }
      setError(errorText(cause));
    } finally {
      pending.current = undefined;
      setStatus("");
      setActiveId("");
    }
  }

  const busy = !!status;
  const matches = catalog?.studies.filter(item => (item.name + " " + item.id).toLowerCase().includes(filter.trim().toLowerCase())) || [];
  const imported = batch?.filter(row => row.saved).length || 0;
  const isLink = /[/.]/.test(input);
  const linkCount = input.trim().split(/[\s,]+/).filter(Boolean).length;
  const showAccount = !batch || !!resume;
  return <div className="fb-study-import">
    <header className="fb-study-import-head">
      <h2>Import Lichess studies</h2>
      <p>Each study becomes a separate study in your local repertoire.</p>
    </header>
    {showAccount && <section className="fb-study-account" aria-label="Lichess account">
      <div><strong>{account ? "Connected as @" + account.username : "Private and shared studies"}</strong>
        {!account && <small>Give Freebase read access to your Lichess studies.</small>}</div>
      {account ? <div className="fb-actions">
        <button type="button" disabled={busy} onClick={() => { setInput(account.username); void run({ username: account.username }); }}>My studies</button>
        <button type="button" disabled={busy} onClick={() => { setInput(""); void run({ shared: true }); }}>Shared with me</button>
        <button type="button" disabled={busy} onClick={() => { setAccount(undefined); setCatalog(undefined); setSelected([]); setError(""); }}>Disconnect</button>
      </div> : <button type="button" disabled={busy} onClick={() => void run("connect")}>Connect to Lichess</button>}
    </section>}
    {!batch && <form onSubmit={event => { event.preventDefault(); void run(); }}>
      <label>Username or study links
        <textarea rows={2} autoFocus autoComplete="off" spellCheck={false} value={input} placeholder="@username or paste one or more Lichess study links"
          disabled={busy} onChange={event => { setInput(event.target.value); setCatalog(undefined); setSelected([]); setResume(undefined); setError(""); }}/>
      </label>
      <button className="primary" type="submit" disabled={!input.trim() || busy}>{isLink ? linkCount > 1 ? "Import linked studies" : "Import study" : "Find studies"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {busy && <div className="fb-study-progress"><span role="status">{status}</span>
      <button type="button" onClick={() => pending.current?.abort()}>Cancel</button></div>}
    {!batch && catalog && <section className="fb-study-catalog" aria-label="Studies found">
      <h3>{catalog.studies.length} {catalog.studies.length === 1 ? "study" : "studies"} {catalog.label}</h3>
      {!catalog.studies.length && <p>No studies are visible here. You can also paste a study link above.</p>}
      {!!catalog.studies.length && <>
        <div className="fb-study-list-tools">
          <input type="search" aria-label="Filter studies" placeholder="Filter by title or ID" value={filter} onChange={event => setFilter(event.target.value)}/>
          <button type="button" disabled={busy || !matches.some(item => !selected.includes(item.id))}
            onClick={() => setSelected([...new Set([...selected, ...matches.map(item => item.id)])])}>{filter.trim() ? "Select matches" : "Select all"}</button>
        </div>
        {!matches.length && <p>No matching titles or IDs.</p>}
        <ul>{matches.map(item => <li key={item.id}><label className="fb-study-choice">
          <input type="checkbox" checked={selected.includes(item.id)} aria-label={item.name + " (" + item.id + ")"} disabled={busy}
            onChange={() => setSelected(ids => ids.includes(item.id) ? ids.filter(id => id !== item.id) : [...ids, item.id])}/>
          <span><strong>{item.name}</strong><small>{item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() + " · " : ""}{item.id}</small></span>
        </label></li>)}</ul>
        <footer><span>{selected.length} selected</span>
          {!!selected.length && <button type="button" disabled={busy} onClick={() => setSelected([])}>Clear</button>}
          <button className="primary" type="button" disabled={busy || !selected.length} onClick={() => void run({ rows: catalog.studies.filter(item => selected.includes(item.id)) })}>
            Import {selected.length || ""} {selected.length === 1 ? "study" : "studies"}
          </button></footer>
      </>}
    </section>}
    {batch && <section className="fb-study-receipt" aria-label="Import results">
      <h3>{imported} of {batch.length} {batch.length === 1 ? "study" : "studies"} imported</h3>
      <ul>{batch.map(row => <li key={row.id}><div>
        <strong>{row.saved?.name || row.name || row.id}</strong>
        {row.saved ? <small>{row.saved.chapters} {row.saved.chapters === 1 ? "chapter" : "chapters"} in Repertoire{row.saved.report ? " · " + row.saved.report.rejectedCount + " skipped" : ""}</small>
          : row.error ? <small role="alert">{row.error}</small> : <small>{row.id === activeId ? "Importing…" : "Waiting"}</small>}
      </div>{row.saved && <button type="button" disabled={busy} aria-label={"Open " + row.saved.name} onClick={() => row.saved && onOpen(row.saved)}>Open</button>}</li>)}</ul>
      {!busy && <footer>
        <button type="button" onClick={() => { setBatch(undefined); setSelected([]); setError(""); setResume(undefined); }}>Back to search</button>
        {imported < batch.length && !resume && <button className="primary" type="button" onClick={() => void run({ rows: batch })}>Retry remaining</button>}
      </footer>}
    </section>}
  </div>;
}
