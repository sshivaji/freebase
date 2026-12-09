import { useEffect, useRef, useState } from 'react';
import { DatabaseIcon } from './DatabaseIcon';
import { DatabaseClient } from './database';
import type { Library } from './model';
import { sharedLibrary } from './existing-library';
import { openTwicArchive } from './twic-archive';
import { MAX_TWIC_ZIP_BYTES, TWIC_SOURCE, validateTwicManifest, validTwicIssue, type TwicIssue, type TwicManifest } from './twic-manifest';

const preference = 'freebase.twic.auto';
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
  const control=useRef<AbortController>(), cancelImport=useRef<()=>void>();
  const callbacks=useRef({onReady,onChange}); callbacks.current={onReady,onChange};
  const available=libraries.filter(l=>l.twic?.complete).sort((a,b)=>b.twic!.issue-a.twic!.issue)[0];
  const selected=libraries.find(l=>l.twic?.issue===issue && l.twic?.complete) || available;
  const stop=()=>{control.current?.abort();cancelImport.current?.();};
  async function start() {
    if(control.current) return;
    const controller=new AbortController();control.current=controller;
    setBusy(true);setFailed(false);setUnavailable(false);setMessage('Checking the latest TWIC issue…');
    const client=new DatabaseClient();
    try {
      if(!navigator.locks) throw new Error('Automatic TWIC import needs a browser with Web Locks support.');
      await navigator.locks.request('freebase:twic-import',{signal:controller.signal},async()=>{
        const base=new URL('data/twic/', sharedLibrary ?? new URL(import.meta.env.BASE_URL, location.origin));
        const response=await fetch(new URL(hosted ? 'catalog.json' : 'latest.json',base),{
          signal:AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]), credentials:'omit', cache:'no-store',
        });
        if(response.status===204 || response.status===404 || response.headers.get('content-type')?.includes('text/html')) {
          setUnavailable(true);setMessage('');return;
        }
        if(!response.ok) throw new Error('TWIC is unavailable right now. Your saved games are still available.');
        const info=await response.json();
        let manifest:TwicManifest|undefined;
        let entries:TwicIssue[];
        if (hosted) {
          if (!Array.isArray(info.issues) || !info.issues.length || !info.issues.every(validTwicIssue) || !Number.isFinite(info.checkedAt))
            throw new Error('Invalid TWIC issue list.');
          entries=info.issues;
        } else {
          manifest=validateTwicManifest(info);
          entries=[manifest];
        }
        const latest=entries[0];setIssue(latest.issue);
        const stored:Library[]=await client.request('libraries');
        const existing=stored.find(l=>l.id===`twic-${latest.issue}`);
        const finish=async(library:Library, stale:boolean | undefined)=> {
          setMessage(`${stale ? 'Saved issue · ' : ''}${library.count.toLocaleString()} games · ${latest.published}${library.twic?.rejected ? ` · ${library.twic.rejected} records could not be imported` : ''}`);
          await callbacks.current.onReady(library);
        };
        const stale=hosted ? Date.now()-info.checkedAt>60*60*1000 : manifest?.stale;
        const newestInstalled=Math.max(0,...stored.filter(l=>l.twic?.complete).map(l=>l.twic!.issue));
        const missing=newestInstalled && newestInstalled<latest.issue
          ? entries.filter(entry=>entry.issue>newestInstalled).reverse() : [latest];
        if(existing?.twic?.complete) {await finish(existing,stale);return;}
        for (const entry of missing) {
          controller.signal.throwIfAborted();
          const label=`TWIC ${entry.issue}`;
          setMessage(`Downloading ${label}…`);
          const local=manifest;
          const name=local?.file ?? `twic${entry.issue}g.zip`;
          const download=await fetch(new URL(name,base),{
            signal:AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]), credentials:'omit', cache:'no-store',
          });
          if(!download.ok || !download.body) throw new Error('TWIC download failed. Try again when connected.');
          const limit=local?.bytes ?? MAX_TWIC_ZIP_BYTES;
          const total=local?.bytes ?? Number(download.headers.get('content-length'));
          const reader=download.body.getReader(), parts:ArrayBuffer[]=[];let received=0;
          try {
            for(;;) {
              const part=await reader.read();if(part.done) break;
              received+=part.value.length;
              if(received>limit) throw new Error('TWIC download exceeded its expected size.');
              parts.push(new Uint8Array(part.value).buffer);
              if(total>0) setMessage(`Downloading ${label} · ${Math.min(100,Math.round(received/total*100))}%`);
            }
          } catch(error) {await reader.cancel().catch(()=>{});throw error;}
          finally {reader.releaseLock();}
          controller.signal.throwIfAborted();
          if(!local) setMessage(`Unpacking ${label}…`);
          const payload=local ? { manifest:local, file:new File(parts,name,{type:'application/x-chess-pgn'}) }
            : await openTwicArchive(new Blob(parts),entry,info.checkedAt,controller.signal);
          controller.signal.throwIfAborted();
          setMessage(`Indexing ${label}…`);
          const task=client.request('importTwic',payload,progress=>setMessage(`${label} · ${progress.message}`));
          cancelImport.current=task.cancel;
          const result=await task;
          cancelImport.current=undefined;
          if(result.cancelled) throw new DOMException('Stopped','AbortError');
          if(entry.issue===latest.issue) await finish(result.library,stale);
          else callbacks.current.onChange();
        }
      });
    } catch(error) {
      setFailed(!controller.signal.aborted);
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
    const refresh=window.setInterval(()=> {if(!document.hidden) void start();},60*60*1000);
    return ()=>{window.clearInterval(refresh);stop();};
  },[ready,enabled]);
  return <section className="fb-twic" aria-label="TWIC games">
    <div className="fb-twic-title">
      {selected && <button className="primary" onClick={()=>onOpen(selected.id)}><DatabaseIcon name="open"/>Open TWIC {selected.twic!.issue}</button>}
      {busy ? <button onClick={stop}><DatabaseIcon name="pause"/>Pause TWIC</button>
        : !unavailable && <button className={selected ? undefined : 'primary'} disabled={!ready} onClick={()=>void start()}>
          <DatabaseIcon name={failed || selected ? "refresh" : "download"}/>{failed ? 'Retry TWIC' : selected ? 'Check for newer issue' : 'Download latest issue'}
        </button>}
    </div>
    {message && <p aria-live="polite">{message}</p>}
    {unavailable && <p>Download a PGN ZIP or CBV from the archive, then open it under From your device.</p>}
    {!unavailable && <label><input type="checkbox" checked={enabled} onChange={e=> {
      const value=e.target.checked;try {localStorage.setItem(preference,String(value));} catch {/* Optional preference. */}
      setEnabled(value);
    }}/>Download latest issue on startup</label>}
    <a href={TWIC_SOURCE} target="_blank" rel="noreferrer">TWIC archive</a> <small>· personal use</small>
  </section>;
}
