import { useEffect, useRef, useState } from 'react';
import { DatabaseClient } from './database';
import type { Library } from './model';
import { sharedLibrary } from './existing-library';
import { TWIC_SOURCE, validateTwicManifest } from './twic-manifest';

const preference = 'freebase.twic.auto';
const preferenceEvent = 'freebase:twic-preference';
function autoEnabled() { try { return localStorage.getItem(preference) !== 'false'; } catch { return true; } }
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
        const response=await fetch(new URL('latest.json',base),{signal:controller.signal,credentials:'omit',cache:'no-store'});
        if(response.status===204 || response.status===404 || response.headers.get('content-type')?.includes('text/html')) {
          setUnavailable(true);setMessage('');return;
        }
        if(!response.ok) throw new Error('TWIC is unavailable right now. Your saved games are still available.');
        const manifest=validateTwicManifest(await response.json());setIssue(manifest.issue);
        const stored:Library[]=await client.request('libraries');
        const existing=stored.find(l=>l.id===`twic-${manifest.issue}`);
        const finish=async(library:Library)=> {
          setMessage(`${manifest.stale ? 'Saved issue · ' : ''}${library.count.toLocaleString()} games · ${manifest.published}${library.twic?.rejected ? ` · ${library.twic.rejected} records could not be imported` : ''}`);
          await callbacks.current.onReady(library);
        };
        if(existing?.twic?.complete) {await finish(existing);return;}
        setMessage(`Downloading TWIC ${manifest.issue}…`);
        const download=await fetch(new URL(manifest.file,base),{signal:controller.signal,credentials:'omit'});
        if(!download.ok || !download.body) throw new Error('TWIC download failed. Try again when connected.');
        const reader=download.body.getReader(), parts:ArrayBuffer[]=[];let received=0;
        try {
          for(;;) {
            const part=await reader.read();if(part.done) break;
            received+=part.value.length;
            if(received>manifest.bytes) throw new Error('TWIC download exceeded its expected size.');
            parts.push(new Uint8Array(part.value).buffer);
            setMessage(`Downloading TWIC ${manifest.issue} · ${Math.min(100,Math.round(received/manifest.bytes*100))}%`);
          }
        } catch(error) {await reader.cancel().catch(()=>{});throw error;}
        finally {reader.releaseLock();}
        controller.signal.throwIfAborted();
        setMessage(`Indexing TWIC ${manifest.issue}…`);
        const task=client.request('importTwic',{manifest,file:new File(parts,manifest.file,{type:'application/x-chess-pgn'})},progress=>setMessage(`TWIC ${manifest.issue} · ${progress.message}`));
        cancelImport.current=task.cancel;
        const result=await task;
        if(result.cancelled) throw new DOMException('Stopped','AbortError');
        await finish(result.library);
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
    if(ready && enabled) void start();
    return stop;
  },[ready,enabled]);
  return <section className="fb-twic" aria-label="TWIC games">
    <div className="fb-twic-title">
      {selected ? <button className="fb-link" onClick={()=>onOpen(selected.id)}>TWIC {selected.twic!.issue}</button>
        : <a href={TWIC_SOURCE} target="_blank" rel="noreferrer">The Week in Chess ↗</a>}
      {busy ? <button className="fb-link" onClick={stop}>Pause TWIC</button>
        : !unavailable && <button className="fb-link" disabled={!ready} onClick={()=>void start()}>{failed ? 'Retry TWIC' : 'Check TWIC'}</button>}
    </div>
    {message && <p aria-live="polite">{message}</p>}
    {unavailable && <p>Choose an issue in the archive, then import its extracted PGN.</p>}
    {!unavailable && <label><input type="checkbox" checked={enabled} onChange={e=> {
      const value=e.target.checked;try {localStorage.setItem(preference,String(value));} catch {/* Optional preference. */}
      setEnabled(value);
    }}/>Download latest issue on startup</label>}
    <small><a href={TWIC_SOURCE} target="_blank" rel="noreferrer">TWIC archive</a> · personal use</small>
  </section>;
}
