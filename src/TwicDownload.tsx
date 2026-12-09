import { useEffect, useRef, useState } from 'react';
import { DatabaseIcon } from './DatabaseIcon';
import { DatabaseClient } from './database';
import type { Library } from './model';
import { readTwicCatalog, twicBase } from './twic-catalog';
import { TwicIssuePicker, type IssueBatch } from './TwicIssuePicker';
import { openTwicArchive } from './twic-archive';
import { MAX_TWIC_ZIP_BYTES, TWIC_SOURCE, validateTwicManifest, type TwicIssue, type TwicManifest } from './twic-manifest';

const preference = 'freebase.twic.auto';
const updateCursor = 'freebase.twic.followedThrough';
const checkInterval = 60 * 60 * 1000;
function followedThrough() {
  try { return Number(localStorage.getItem(updateCursor)) || 0; } catch { return 0; }
}
function rememberIssue(issue: number) {
  try { localStorage.setItem(updateCursor, String(issue)); } catch { /* Storage can be unavailable. */ }
}
const preferenceEvent = 'freebase:twic-preference';
const hosted = import.meta.env.VITE_FREEBASE_HOSTED_TWIC === '1';
function autoEnabled() {
  try {
    const saved = localStorage.getItem(preference);
    return saved === null ? !hosted : saved === 'true';
  } catch { return !hosted; }
}
export function disableTwicDownload() {
  try { localStorage.setItem(preference, 'false'); } catch { /* Optional preference. */ }
  window.dispatchEvent(new Event(preferenceEvent));
}
export function TwicDownload({ ready, libraries, onReady, onChange, onOpen }: {
  ready:boolean; libraries:Library[]; onReady:(library:Library)=>void|Promise<void>; onChange:()=>void; onOpen:(id:string)=>void;
}) {
  const [enabled,setEnabled]=useState(autoEnabled), [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(''), [failed,setFailed]=useState(false), [unavailable,setUnavailable]=useState(false);
  const [issue,setIssue]=useState<number>();
  const retryBatch=useRef<IssueBatch>(), lastCheck=useRef(0);
  const [paused,setPaused]=useState(false);
  const complete = new Set(libraries.flatMap(lib => lib.twic?.complete ? [lib.twic.issue] : []));
  const control=useRef<AbortController>(), cancelImport=useRef<()=>void>();
  const callbacks=useRef({onReady,onChange}); callbacks.current={onReady,onChange};
  const available=libraries.filter(l=>l.twic?.complete).sort((a,b)=>b.twic!.issue-a.twic!.issue)[0];
  const selected=libraries.find(l=>l.twic?.issue===issue && l.twic?.complete) || available;
  const stop=()=>{control.current?.abort();cancelImport.current?.();};
  async function start(batch?: IssueBatch) {
    if(control.current) return;
    const controller=new AbortController();control.current=controller;
    retryBatch.current=batch;
    if (!batch) lastCheck.current=Date.now();
    setPaused(false);setBusy(true);setFailed(false);setUnavailable(false);setMessage(batch ? 'Checking saved issues…' : 'Checking the latest TWIC issue…');
    const client=new DatabaseClient();
    try {
      if(!navigator.locks) throw new Error('Automatic TWIC import needs a browser with Web Locks support.');
      await navigator.locks.request('freebase:twic-import',{signal:controller.signal},async()=>{
        let manifest: TwicManifest | undefined;
        let entries: TwicIssue[], checkedAt: number, historyUnavailable = false;
        if (batch || hosted) {
          const catalog = batch?.catalog ?? await readTwicCatalog(controller.signal);
          entries=catalog.issues; checkedAt=catalog.checkedAt; historyUnavailable=!!catalog.historyUnavailable;
        } else {
          const response=await fetch(new URL('latest.json', twicBase), {
            signal:AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]), credentials:'omit', cache:'no-store',
          });
          if(response.status===204 || response.status===404 || response.headers.get('content-type')?.includes('text/html')) {
            setUnavailable(true);setMessage('');return;
          }
          if(!response.ok) throw new Error('TWIC is unavailable right now. Your saved games are still available.');
          manifest=validateTwicManifest(await response.json());
          entries=[manifest]; checkedAt=manifest.checkedAt;
        }
        const latest=entries[0];
        const stored:Library[]=await client.request('libraries');
        const saved = new Map(stored.flatMap(lib => lib.twic?.complete ? [[lib.twic.issue,lib] as const] : []));
        // An archive download must never turn a historical issue into the starting
        // point for hundreds of unsolicited weekly updates.
        const prior=followedThrough();
        const partial=stored.filter(lib => lib.twic && !lib.twic.complete).map(lib => lib.twic!.issue);
        const cursor=prior || (saved.size ? Math.max(...saved.keys()) : partial.length ? Math.max(...partial)-1 : latest.issue-1);
        if (!prior) rememberIssue(cursor);
        if (!batch && manifest && latest.issue > cursor+1) {
          const catalog=await readTwicCatalog(controller.signal);
          entries=[latest, ...catalog.issues.filter(entry => entry.issue < latest.issue)];
          checkedAt=catalog.checkedAt; historyUnavailable=!!catalog.historyUnavailable;
        }
        if (!batch && historyUnavailable && cursor+1 < entries.at(-1)!.issue)
          throw new Error('Waiting for the older TWIC listings to catch up on missed issues. Try again when connected.');
        const wanted=batch?.issues ?? entries.filter(entry => entry.issue > cursor || entry.issue === latest.issue);
        const missing=wanted.filter(entry => !saved.has(entry.issue)).sort((a,b) => a.issue-b.issue);
        const newest=wanted[0]; setIssue(newest.issue);
        const stale=manifest?.stale || Date.now()-checkedAt>checkInterval;
        for (const [index,entry] of missing.entries()) {
          controller.signal.throwIfAborted();
          const label=`TWIC ${entry.issue}`;
          const prefix=missing.length > 1 ? `Issue ${index+1} of ${missing.length} · ` : '';
          const progress=(text:string)=>setMessage(prefix+text);
          progress(`Downloading ${label}…`);
          const local=manifest?.issue === entry.issue ? manifest : undefined;
          const name=local?.file ?? `twic${entry.issue}g.zip`;
          const download=await fetch(new URL(name,twicBase),{
            signal:AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]), credentials:'omit', cache:'no-store',
          });
          if(!download.ok || !download.body) throw new Error(`${label} download failed. Try again when connected.`);
          const limit=local?.bytes ?? MAX_TWIC_ZIP_BYTES;
          const total=local?.bytes ?? Number(download.headers.get('content-length'));
          const reader=download.body.getReader(), parts:ArrayBuffer[]=[];let received=0;
          try {
            for(;;) {
              const part=await reader.read();if(part.done) break;
              received+=part.value.length;
              if(received>limit) throw new Error('TWIC download exceeded its expected size.');
              parts.push(new Uint8Array(part.value).buffer);
              if(total>0) progress(`Downloading ${label} · ${Math.min(100,Math.round(received/total*100))}%`);
            }
          } catch(error) {await reader.cancel().catch(()=>{});throw error;}
          finally {reader.releaseLock();}
          controller.signal.throwIfAborted();
          if(!local) progress(`Unpacking ${label}…`);
          const payload=local ? { manifest:local, file:new File(parts,name,{type:'application/x-chess-pgn'}) }
            : await openTwicArchive(new Blob(parts),entry,checkedAt,controller.signal);
          controller.signal.throwIfAborted();
          progress(`Indexing ${label}…`);
          const task=client.request('importTwic',payload,event=>progress(`${label} · ${event.message}`));
          cancelImport.current=task.cancel;
          const result=await task;
          cancelImport.current=undefined;
          if(result.cancelled) throw new DOMException('Stopped','AbortError');
          saved.set(entry.issue,result.library);
          if (!batch) rememberIssue(Math.max(cursor,entry.issue));
          if (index+1 < missing.length) callbacks.current.onChange();
        }
        if (!batch) rememberIssue(Math.max(cursor,latest.issue));
        const library=saved.get(newest.issue)!;
        const summary=wanted.length > 1 || batch
          ? `${missing.length} downloaded · ${wanted.length-missing.length} already saved`
          : `${missing.length ? 'Downloaded' : 'Up to date'} · TWIC ${newest.issue} · ${library.count.toLocaleString()} games · ${newest.published}`;
        setMessage(`${stale ? 'Cached issue list · ' : ''}${summary}${library.twic?.rejected ? ` · TWIC ${newest.issue} skipped ${library.twic.rejected} unreadable records` : ''}`);
        await callbacks.current.onReady(library);
      });
    } catch(error) {
      setPaused(controller.signal.aborted);setFailed(!controller.signal.aborted);
      setMessage(controller.signal.aborted ? 'TWIC download paused. Saved games are kept.' : error instanceof Error ? error.message : 'TWIC download failed.');
      callbacks.current.onChange();
    } finally {
      client.close();cancelImport.current=undefined;control.current=undefined;setBusy(false);
    }
  }
  useEffect(()=> {
    const changed=()=>setEnabled(autoEnabled());
    window.addEventListener(preferenceEvent,changed);window.addEventListener('storage',changed);
    return ()=>{window.removeEventListener(preferenceEvent,changed);window.removeEventListener('storage',changed);};
  },[]);
  useEffect(()=> {
    if(!ready || !enabled) return;
    void start();
    const whenVisible=()=>{if(!document.hidden && Date.now()-lastCheck.current>=checkInterval) void start();};
    const whenOnline=()=>{if(!document.hidden) void start(); else lastCheck.current=0;};
    const refresh=window.setInterval(whenVisible,checkInterval);
    document.addEventListener('visibilitychange',whenVisible);
    window.addEventListener('online',whenOnline);
    return ()=>{
      window.clearInterval(refresh);
      document.removeEventListener('visibilitychange',whenVisible);window.removeEventListener('online',whenOnline);
    };
  },[ready,enabled]);
  useEffect(()=>stop,[]);
  return <section className="fb-twic" aria-label="TWIC games">
    <div className="fb-twic-title">
      {selected && <button className="primary" onClick={()=>onOpen(selected.id)}><DatabaseIcon name="open"/>Open TWIC {selected.twic!.issue}</button>}
      {busy ? <button onClick={stop}><DatabaseIcon name="pause"/>Pause TWIC</button>
        : <button className={selected ? undefined : 'primary'} disabled={!ready} onClick={()=>void start(failed || paused ? retryBatch.current : undefined)}>
          <DatabaseIcon name={failed || selected ? "refresh" : "download"}/>{failed ? 'Retry TWIC' : paused ? 'Resume TWIC' : selected ? 'Check for newer issue' : 'Download latest issue'}
        </button>}
    </div>
    {ready && !unavailable && <TwicIssuePicker saved={complete} busy={busy} onDownload={batch=>void start(batch)}/>}
    {message && <p aria-live="polite">{message}</p>}
    {unavailable && <p>Download a PGN ZIP or CBV from the archive, then open it under From your device.</p>}
    {!unavailable && <label><input type="checkbox" checked={enabled} onChange={e=> {
      const value=e.target.checked;try {localStorage.setItem(preference,String(value));} catch {/* Optional preference. */}
      if (!value && !retryBatch.current) stop();
      setEnabled(value);
    }}/>Keep TWIC up to date automatically</label>}
    <a href={TWIC_SOURCE} target="_blank" rel="noreferrer">TWIC archive</a> <small>· personal use</small>
  </section>;
}
