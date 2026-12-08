import { useEffect, useRef, useState } from "react";
import { errorText } from "./helpers";
import { downloadLichessStudy, listLichessStudies, StudySignInRequired, studySource, type LichessStudy } from "./lichess-studies";
import { connectStudyAccount, type StudyAccount } from "./lichess-study-auth";

type StudySelection = LichessStudy | { id: string } | { username: string } | { shared: true };
interface Props {
  onImport: (name: string, file: File) => void;
  account?: StudyAccount;
  setAccount: (account?: StudyAccount) => void;
}

export function LichessStudyImport({ onImport, account, setAccount }: Props) {
  const [input, setInput] = useState("");
  const [resume, setResume] = useState<StudySelection>();
  const [catalog, setCatalog] = useState<{ label: string; studies: LichessStudy[] }>();
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const pending = useRef<AbortController>();
  useEffect(() => () => pending.current?.abort(), []);
  const isLink = /[/.]/.test(input);
  async function load(source: StudySelection, accessToken: string, signal: AbortSignal) {
    if ("id" in source) {
      setStatus("Downloading chapters from Lichess…");
      const { name, file } = await downloadLichessStudy(source.id, accessToken, signal, "name" in source ? source.name : undefined);
      signal.throwIfAborted();
      onImport(name, file);
      return;
    }
    setCatalog(undefined);
    setFilter("");
    setStatus("Finding studies…");
    const studies = await listLichessStudies(source, accessToken, signal);
    signal.throwIfAborted();
    setCatalog({ label: "username" in source ? "by @" + source.username : "shared with me", studies });
  }
  async function submit(selection?: StudySelection | "connect") {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    let source = selection === "connect" ? resume : selection;
    try {
      let accessToken = account?.token || "";
      if (selection === "connect") {
        setStatus("Waiting for Lichess sign-in…");
        const connected = await connectStudyAccount(controller.signal);
        controller.signal.throwIfAborted();
        setAccount(connected);
        setCatalog(undefined);
        accessToken = connected.token;
        source ??= input.trim() ? studySource(input) : { username: connected.username };
      }
      source ??= studySource(input);
      await load(source, accessToken, controller.signal);
      setResume(undefined);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof StudySignInRequired) {
        setAccount(undefined);
        setCatalog(undefined);
        setResume(source);
      }
      setError(errorText(cause));
    } finally {
      if (pending.current === controller) { pending.current = undefined; setStatus(""); }
    }
  }
  function cancel() {
    pending.current?.abort();
    pending.current = undefined;
    setStatus("");
  }
  const matches = catalog?.studies.filter(item => (item.name + " " + item.id).toLowerCase().includes(filter.trim().toLowerCase()));
  return <div className="fb-study-import">
    <h2>Import a Lichess study</h2>
    <p>Import by username or study link. All chapters are saved in Repertoire on this device.</p>
    <section className="fb-study-account" aria-label="Private studies">
      {account ? <>
        <strong>Connected as @{account.username}</strong>
        <div className="fb-actions">
          <button type="button" disabled={!!status} onClick={() => { setInput(account.username); void submit({ username: account.username }); }}>My studies</button>
          <button type="button" disabled={!!status} onClick={() => { setInput(""); void submit({ shared: true }); }}>Shared with me</button>
          <button type="button" disabled={!!status} onClick={() => { setAccount(undefined); setCatalog(undefined); setError(""); }}>Disconnect</button>
        </div>
      </> : <>
        <strong>Private studies</strong>
        <p>Allow Freebase to read your private and shared studies.</p>
        <button className="primary" type="button" disabled={!!status} onClick={() => void submit("connect")}>Connect to Lichess</button>
      </>}
    </section>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label>Username or study link
        <input autoFocus autoComplete="off" spellCheck={false} value={input} placeholder="@username or https://lichess.org/study/…"
          disabled={!!status} onChange={event => { setInput(event.target.value); setCatalog(undefined); setResume(undefined); setError(""); }}/>
      </label>
      <button className="primary" type="submit" disabled={!input.trim() || !!status}>{isLink ? "Import study" : "Find studies"}</button>
    </form>
    {status && <div className="fb-actions"><span role="status">{status}</span><button type="button" onClick={cancel}>Cancel</button></div>}
    {error && <p role="alert">{error}</p>}
    {catalog && <section aria-label="Studies found">
      <h3>{catalog.studies.length} {catalog.studies.length === 1 ? "study" : "studies"} {catalog.label}</h3>
      {!catalog.studies.length && <p>No studies are visible here. You can also paste a study link above.</p>}
      {catalog.studies.length > 1 && <input type="search" aria-label="Filter studies" placeholder="Filter by title or ID" value={filter} onChange={event => setFilter(event.target.value)}/>}
      {!!catalog.studies.length && !matches?.length && <p>No matching titles or IDs.</p>}
      <ul>{matches?.map(item => <li key={item.id}>
        <div><strong>{item.name}</strong><small>{item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() + " · " : ""}{item.id}</small></div>
        <button type="button" aria-label={`Import ${item.name} (${item.id})`} disabled={!!status} onClick={() => void submit(item)}>Import</button>
      </li>)}</ul>
    </section>}
  </div>;
}
