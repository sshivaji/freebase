import { useEffect, useRef, useState } from 'react';
import { DatabaseIcon } from "./DatabaseIcon";
import { DatabaseClient, type Progress } from './database';
import { LUMBRAS_PGN } from './existing-library';
import type { Library } from './model';

const preference = 'freebase.lumbras.auto';
const preferenceEvent = 'freebase:lumbras-preference';
export const lumbrasImportLock = 'freebase:lumbras-import';
function autoEnabled() {
  try { return localStorage.getItem(preference) === 'true'; } catch { return false; }
}
function setPreference(enabled: boolean) {
  try { localStorage.setItem(preference, String(enabled)); } catch { /* Browser storage is optional. */ }
  window.dispatchEvent(new Event(preferenceEvent));
}
export function disableLumbrasDownload() { setPreference(false); }

export function LumbrasDownload({ ready, library, onChange, onOpen }: {
  ready: boolean;
  library?: Library;
  onChange: () => void;
  onOpen: (id: string) => void;
}) {
  const [enabled, setEnabled] = useState(autoEnabled);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Progress>();
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController>();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const stop = () => active.current?.abort();

  async function install() {
    if (active.current || !ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    setFailed(false);
    setStatus({ message: 'Checking for the latest Lumbra OTB release…' });
    const client = new DatabaseClient();
    try {
      if (!navigator.locks) throw new Error('Automatic Lumbra import needs a browser with Web Locks support.');
      await navigator.locks.request(lumbrasImportLock, { signal }, async () => {
        const { latestLumbras, openLumbrasArchive } = await import('./lumbras-source');
        const source = await latestLumbras(signal);
        const { release } = source;
        const libraries = await client.request<Library[]>('libraries');
        const installed = libraries.find(item => item.lumbras?.year === release.year && item.lumbras?.sha256 === release.sha256);
        if (installed) {
          setStatus({ message: `${installed.count.toLocaleString()} games · ${release.year} OTB is up to date.` });
          return;
        }
        setStatus({ message: `Downloading Lumbra OTB ${release.year}…` });
        await openLumbrasArchive(source, signal, setStatus, async file => {
          setStatus({ message: `Indexing Lumbra OTB ${release.year}…` });
          const task = client.request<{ cancelled: boolean; library: Library; rejectedCount: number }>(
            'importLumbras', { file, release }, setStatus,
          );
          signal.addEventListener('abort', task.cancel, { once: true });
          try {
            const result = await task;
            signal.throwIfAborted();
            const rejected = result.rejectedCount ? ` · ${result.rejectedCount.toLocaleString()} games skipped` : '';
            setStatus({ message: `${result.library.count.toLocaleString()} games installed${rejected}.` });
          } finally { signal.removeEventListener('abort', task.cancel); }
        });
      });
    } catch (error) {
      setFailed(!signal.aborted);
      setStatus({ message: signal.aborted ? 'Download paused. Indexed games are kept.' :
        error instanceof Error ? error.message : 'Lumbra’s download failed.' });
    } finally {
      client.close();
      active.current = undefined;
      setBusy(false);
      onChangeRef.current();
    }
  }

  useEffect(() => {
    const changed = () => setEnabled(autoEnabled());
    window.addEventListener(preferenceEvent, changed);
    window.addEventListener('storage', changed);
    return () => {
      window.removeEventListener(preferenceEvent, changed);
      window.removeEventListener('storage', changed);
      stop();
    };
  }, []);
  useEffect(() => {
    if (!ready || !enabled) return;
    void install();
    const refresh = window.setInterval(() => { if (!document.hidden) void install(); }, 6 * 60 * 60 * 1000);
    return () => { window.clearInterval(refresh); stop(); };
  }, [ready, enabled]);

  return <div className="fb-lumbras-install">
    <p>Over-the-board tournament games, indexed on this device.</p>
    <div className="fb-actions">
      {library && <button className="primary" onClick={() => onOpen(library.id)}><DatabaseIcon name="open"/><span>Open {library.name}</span></button>}
      {busy ? <button onClick={stop}><DatabaseIcon name="pause"/>Pause Lumbra download</button>
        : <button className={library ? undefined : 'primary'} disabled={!ready} onClick={() => void install()}>
          <DatabaseIcon name={failed || library?.lumbras?.sha256 ? "refresh" : "download"}/>{failed ? 'Retry Lumbra download' : library?.lumbras?.sha256 ? 'Check for Lumbra updates' : 'Download latest OTB games'}
        </button>}
    </div>
    {status && <p role={failed ? 'alert' : 'status'}>{status.message}
      {status.total && status.current !== undefined ? ` · ${Math.min(100, Math.floor(status.current * 100 / status.total))}%` : ''}</p>}
    <label><input type="checkbox" checked={enabled} onChange={event => {
      setEnabled(event.target.checked);
      setPreference(event.target.checked);
    }}/>Download new OTB releases automatically</label>
    <p><a href={LUMBRAS_PGN} target="_blank" rel="noreferrer">Lumbra’s PGN downloads</a>
      {' · '}<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noreferrer">CC BY-NC 4.0</a></p>
  </div>;
}
