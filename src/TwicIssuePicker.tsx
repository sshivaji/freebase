import { useEffect, useState } from 'react';
import { DatabaseIcon } from './DatabaseIcon';
import { readTwicCatalog } from './twic-catalog';
import type { TwicCatalog, TwicIssue } from './twic-manifest';

export type IssueBatch = { issues: TwicIssue[]; catalog: TwicCatalog };

export function TwicIssuePicker({ saved, busy, onDownload }: {
  saved: Set<number>; busy: boolean; onDownload: (batch: IssueBatch) => void;
}) {
  const [open, setOpen] = useState(false), [attempt, setAttempt] = useState(0);
  const [catalog, setCatalog] = useState<TwicCatalog>(), [error, setError] = useState('');
  const [preset, setPreset] = useState('4'), [first, setFirst] = useState<string>(), [last, setLast] = useState<string>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError(''); setCatalog(undefined);
    readTwicCatalog(controller.signal).then(data => {
      if (!controller.signal.aborted) setCatalog(data);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [open, attempt]);

  const all = catalog?.issues ?? [], newest = all[0]?.issue, oldest = all.at(-1)?.issue;
  const start = first ?? String(all[3]?.issue ?? oldest ?? ''), end = last ?? String(newest ?? '');
  const custom = preset === 'range';
  const valid = !custom || (oldest !== undefined && newest !== undefined && Number.isInteger(+start) &&
    Number.isInteger(+end) && +start >= oldest && +start <= +end && +end <= newest);
  const chosen = custom ? all.filter(x => valid && x.issue >= +start && x.issue <= +end) : all.slice(0,Number(preset));
  const missing = chosen.filter(x => !saved.has(x.issue));
  const gameCount = missing.reduce((total, entry) => total + entry.games, 0);

  return <details className="fb-twic-picker" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><DatabaseIcon name="collection"/>Download more issues</summary>
    {open && (error ? <div><p role="alert">{error}</p><button onClick={() => setAttempt(n => n+1)}>Retry archive</button></div>
      : !catalog ? <p role="status">Loading the TWIC archive…</p>
      : <div className="fb-twic-batch">
        <label>Issues to download
          <select value={preset} disabled={busy} onChange={e => setPreset(e.target.value)}>
            {[4,12,52].map(n => <option key={n} value={n}>Last {n} issues</option>)}
            <option value="range">Choose issue numbers</option>
          </select>
        </label>
        {custom && <div className="fb-twic-range">
          <label>From issue<input type="number" min={oldest} max={newest} value={start}
            disabled={busy} onChange={e => setFirst(e.target.value)}/></label>
          <label>Through issue<input type="number" min={oldest} max={newest} value={end}
            disabled={busy} onChange={e => setLast(e.target.value)}/></label>
        </div>}
        {custom && <small>Available issues {oldest}–{newest}</small>}
        {catalog.historyUnavailable && <p>Older archive listings are temporarily unavailable.</p>}
        <p aria-live="polite">{!valid || !chosen.length ? 'Choose an available issue or range in ascending order.'
          : <>TWIC {chosen.at(-1)!.issue}{chosen.length > 1 && <>–{chosen[0].issue}</>} · {missing.length
            ? <>{gameCount.toLocaleString()} games to download</> : 'All saved'}{missing.length > 0 && chosen.length > missing.length &&
              <> · {chosen.length-missing.length} already saved</>}</>}</p>
        <button className="primary" disabled={busy || !missing.length} onClick={() => onDownload({issues: chosen, catalog})}>
          <DatabaseIcon name="download"/>{missing.length ? `Download ${missing.length} ${missing.length === 1 ? 'issue' : 'issues'}` : 'Download issues'}
        </button>
      </div>)}
  </details>;
}
