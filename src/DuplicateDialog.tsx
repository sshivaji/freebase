import { useEffect, useRef, useState } from "react";
import type { DatabaseClient, Progress } from "./database";
import { glyph, type Library, type Search } from "./model";
import { isReferenceDatabase } from "./database-policy";
import type { DuplicateGroup, DuplicatePreview, DuplicateScan } from "./duplicates";

export function DuplicateDialog({ database, library, search, onChange, onBusy }: {
  database: DatabaseClient; library: Library; search: Search;
  onChange: () => Promise<void>; onBusy: (busy: boolean) => void;
}) {
  const [scan, setScan] = useState<DuplicateScan>(), [scope, setScope] = useState<"all" | "filter">("all");
  const [group, setGroup] = useState<DuplicateGroup>(), [preview, setPreview] = useState<DuplicatePreview>();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<Progress>(), [allow, setAllow] = useState(false);
  const cancel = useRef<() => void>();
  const run = async <T,>(op: string, args: object, receive: (value: T) => Promise<void> | void) => {
    setBusy(true); onBusy(true); setError(""); setNotice("");
    try {
      const task = database.request<T>(op, { db: library.id, ...args }, setProgress); cancel.current = task.cancel;
      await receive(await task);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { cancel.current = undefined; setBusy(false); onBusy(false); setProgress(undefined); }
  };
  const find = () => { setGroup(undefined); setPreview(undefined); setChoices({});
    return run<DuplicateScan>("duplicateCandidates", { search: scope === "filter" ? search : {} }, (result) => setScan(result)); };
  useEffect(() => { void find(); return () => { cancel.current?.(); onBusy(false); }; }, [library.id]);
  const review = (next: DuplicateGroup, baseId = next.members[0].id, headers: Record<string, string> = {}) => {
    setGroup(next); setChoices(headers);
    return run<DuplicatePreview>("previewDuplicateMerge", { members: next.members, baseId, headers }, (result) => setPreview(result));
  };
  return <>
    <h2>Review duplicate games · {library.name}</h2>
    <p>Copies with the same complete mainline, starting position, known players and full date can combine their annotations. Exact copies also qualify. Initials and shared opening prefixes are kept separate.</p>
    <div className="fb-actions"><label>Scan scope <select aria-label="Duplicate scan scope" value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as "all" | "filter")}>
      <option value="all">All saved games</option><option value="filter">Current filtered games</option>
    </select></label><button disabled={busy} onClick={() => void find()}>Rescan duplicates</button></div>
    {isReferenceDatabase(library) && <label><input type="checkbox" checked={allow} disabled={busy} onChange={(e) => setAllow(e.target.checked)} />Allow changes to this reference database</label>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{progress?.message || "Preparing duplicate review…"} <button onClick={() => cancel.current?.()}>Stop</button></p>}
    {scan?.cancelled && <p>Scan stopped. These results cover completed candidate groups; rescan to check the rest.</p>}
    {!!scan?.moreGroups && <p>{scan.moreGroups} additional groups found. Narrow the scan scope or merge these groups and rescan.</p>}
    {scan && !group && <>
      <p>{scan.scanned.toLocaleString()} games checked · {scan.groups.length} groups to review</p>
      {!scan.groups.length && !scan.cancelled && <p>No matching duplicate games found.</p>}
      {scan.groups.map((candidate) => <div className="fb-maintenance-card" key={candidate.members[0].id}>
        <strong>{candidate.members[0].title}</strong>
        <p>{candidate.copies} copies · {candidate.moves} half-moves · {candidate.exact ? "Identical game records" : "Different annotations or headers"}</p>
        {candidate.copies > candidate.members.length && <p>Reviewing the first {candidate.members.length} copies. The other copies stay saved; rescan after merging.</p>}
        <button disabled={busy} onClick={() => { setPreview(undefined); void review(candidate); }}>Review merge…</button>
      </div>)}
    </>}
    {group && preview && <>
      <button disabled={busy} onClick={() => { setGroup(undefined); setPreview(undefined); }}>Back to duplicate groups</button>
      <label>Base game <select aria-label="Base game" disabled={busy} value={preview.baseId} onChange={(e) => void review(group, e.target.value)}>
        {preview.members.map((member, index) => <option key={member.id} value={member.id}>Copy {index + 1} · {member.title}</option>)}
      </select></label>
      <p>Missing headers are filled from the other copies. Choose between conflicting header values below. All comments, symbols and compatible variations are retained; different notes are combined.</p>
      {preview.conflicts.map((conflict) => <label key={conflict.field}>{conflict.field}<select aria-label={`Merged ${conflict.field}`} disabled={busy}
        value={choices[conflict.field] ?? conflict.selected} onChange={(e) => void review(group, preview.baseId, { ...choices, [conflict.field]: e.target.value })}>
        {conflict.values.map((value) => <option key={value}>{value}</option>)}
      </select></label>)}
      {!!preview.annotationConflictCount && <details className="fb-maintenance-card"><summary>Conflicting annotations · {preview.annotationConflictCount} positions</summary>
        <p>Both versions are retained in the merged game. Different move symbols remain available for your later editing.</p>
        {preview.annotations.map((annotation, index) => <div key={index}>
          <strong>{annotation.line}</strong>
          {annotation.comments.map((comment, index) => <pre key={`comment:${index}`}>{comment}</pre>)}
          {annotation.before.map((comment, index) => <pre key={`before:${index}`}>Before move: {comment}</pre>)}
          {!!annotation.symbols.length && <p>Symbols: {annotation.symbols.map((symbols) => symbols.map(glyph).join(" ")).join(" / ")}</p>}
        </div>)}
        {preview.annotationConflictCount > preview.annotations.length && <p>Showing the first {preview.annotations.length} conflicts. The full PGN preview retains all annotations.</p>}
      </details>}
      <label>Merged PGN preview<textarea className="fb-merge-preview" aria-label="Merged PGN preview" readOnly value={preview.pgn} /></label>
      <p>Save one merged game with {preview.nodes - 1} moves across its branches. Move all {preview.members.length} original copies to Trash, where you can undo the merge or restore them alongside the merged game. This uses saved records; unsaved editor changes stay separate.</p>
      <button className="primary" disabled={busy || (isReferenceDatabase(library) && !allow)} onClick={() => void run<{ originals: number }>("mergeDuplicates",
        { members: preview.members, baseId: preview.baseId, headers: choices, allowReferenceMaintenance: allow }, async (result) => {
          setScan((scan) => scan && ({ ...scan, groups: scan.groups.filter((candidate) => candidate !== group) }));
          setGroup(undefined); setPreview(undefined); setNotice(`Merged ${result.originals} copies. Originals are in Trash.`); await onChange();
        })}>Merge {preview.members.length} copies</button>
    </>}
    {group && !preview && !busy && <button onClick={() => { setGroup(undefined); setPreview(undefined); }}>Back to duplicate groups</button>}
  </>;
}
