import { useEffect, useRef, useState } from "react";
import { errorText } from "./helpers";
import { downloadLichessStudy, listLichessStudies, studySource, type LichessStudy } from "./lichess-studies";

export function LichessStudyImport({ onImport }: { onImport: (name: string, file: File) => void }) {
  const [input, setInput] = useState("");
  const [token, setToken] = useState("");
  const [catalog, setCatalog] = useState<{ username: string; studies: LichessStudy[] }>();
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const pending = useRef<AbortController>();
  useEffect(() => () => pending.current?.abort(), []);
  const isLink = /[/.]/.test(input);
  async function submit(study?: LichessStudy) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    try {
      const source = study || studySource(input);
      if ("username" in source) {
        setCatalog(undefined);
        setFilter("");
        setStatus("Finding studies…");
        const studies = await listLichessStudies(source.username, token, controller.signal);
        controller.signal.throwIfAborted();
        setCatalog({ username: source.username, studies });
      } else {
        setStatus("Downloading chapters from Lichess…");
        const { name, file } = await downloadLichessStudy(source.id, token, controller.signal, study?.name);
        controller.signal.throwIfAborted();
        onImport(name, file);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorText(cause));
    } finally {
      pending.current = undefined;
      if (!controller.signal.aborted) setStatus("");
    }
  }
  const matches = catalog?.studies.filter(item => (item.name + " " + item.id).toLowerCase().includes(filter.trim().toLowerCase()));
  return <div className="fb-study-import">
    <h2>Import a Lichess study</h2>
    <p>Find studies by their owner’s username or paste a study or chapter link. All chapters are saved together in Repertoire on this device.</p>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label>Username or study link
        <input autoFocus autoComplete="off" spellCheck={false} value={input} placeholder="@username or https://lichess.org/study/…"
          disabled={!!status} onChange={event => { setInput(event.target.value); setCatalog(undefined); setError(""); }}/>
      </label>
      <details><summary>Private study access</summary>
        <label>Lichess access token
          <input type="password" autoComplete="off" spellCheck={false} value={token} disabled={!!status}
            onChange={event => { setToken(event.target.value); setCatalog(undefined); setError(""); }}/>
        </label>
        <p>Use a <a href="https://lichess.org/account/oauth/token" target="_blank" rel="noreferrer">Lichess token</a> with study:read access. It goes directly to Lichess and is cleared when this dialog closes.</p>
      </details>
      <button className="primary" type="submit" disabled={!input.trim() || !!status}>{isLink ? "Import study" : "Find studies"}</button>
    </form>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
    {catalog && <section aria-label="Studies found">
      <h3>{catalog.studies.length} {catalog.studies.length === 1 ? "study" : "studies"} by @{catalog.username}</h3>
      {!catalog.studies.length && <p>No studies are visible for this username. You can also paste a study link above.</p>}
      {catalog.studies.length > 1 && <input type="search" aria-label="Filter studies" placeholder="Filter by title or ID" value={filter} onChange={event => setFilter(event.target.value)}/>}
      {!!catalog.studies.length && !matches?.length && <p>No matching titles or IDs.</p>}
      <ul>{matches?.map(item => <li key={item.id}>
        <div><strong>{item.name}</strong><small>{item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() + " · " : ""}{item.id}</small></div>
        <button type="button" aria-label={`Import ${item.name} (${item.id})`} disabled={!!status} onClick={() => void submit(item)}>Import</button>
      </li>)}</ul>
    </section>}
  </div>;
}
