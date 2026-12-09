// Official TWIC downloads. The local launcher keeps a private copy on disk.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { MAX_TWIC_BYTES, MAX_TWIC_ZIP_BYTES, TWIC_SOURCE, validateTwicManifest, type TwicManifest } from '../src/twic-manifest';

const CHECK_INTERVAL = 60 * 60 * 1000;
export function twicIssues(html: string) {
  // TWIC's archive has rows with a closing </tr> but no opening tag.
  const issues = html.split(/<\/tr>/i).flatMap(row => {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1].trim());
    const issue = Number(cells[0]), published = cells[1], games = Number(cells[5]?.replaceAll(',', ''));
    if (!Number.isSafeInteger(issue) || issue < 1 || issue > 100000 || !/^\d{4}-\d{2}-\d{2}$/.test(published || '') ||
        !Number.isSafeInteger(games) || games < 1 || !cells[3]?.includes(`/zips/twic${issue}g.zip`)) return [];
    return [{issue, published, games}];
  });
  if (!issues.length) throw new Error('TWIC did not publish recognizable download information.');
  return issues.sort((a,b)=>b.issue-a.issue);
}
export function latestTwic(html: string) { return twicIssues(html)[0]; }
const crcTable = Uint32Array.from({length:256}, (_,i)=> {
  let c=i; for(let n=0;n<8;n++) c=c&1 ? 0xedb88320^(c>>>1) : c>>>1; return c>>>0;
});
export function crc32(bytes: Uint8Array) {
  let crc=0xffffffff; for(const b of bytes) crc=crcTable[(crc^b)&255]^(crc>>>8); return (crc^0xffffffff)>>>0;
}
// ZIP central directory per PKWARE APPNOTE. Only the expected PGN is read into
// memory: no archive paths are extracted to disk, and sizes/CRC are checked.
export function unpackTwic(zip: Buffer, issue: number): Buffer {
  if (zip.length > MAX_TWIC_ZIP_BYTES) throw new Error('TWIC archive is too large.');
  let end=-1;
  for(let i=zip.length-22;i>=Math.max(0,zip.length-65557);i--) {
    if(zip.readUInt32LE(i)===0x06054b50 && i+22+zip.readUInt16LE(i+20)===zip.length) {end=i;break;}
  }
  if(end<0 || zip.readUInt16LE(end+4) || zip.readUInt16LE(end+6)) throw new Error('Invalid TWIC ZIP directory.');
  const count=zip.readUInt16LE(end+10), directorySize=zip.readUInt32LE(end+12);
  let pos=zip.readUInt32LE(end+16);
  if(count<1 || count>100 || count!==zip.readUInt16LE(end+8) || pos+directorySize!==end) throw new Error('Invalid TWIC ZIP directory.');
  let result: Buffer | undefined;
  for(let i=0;i<count;i++) {
    if(pos+46>end || zip.readUInt32LE(pos)!==0x02014b50) throw new Error('Invalid TWIC ZIP entry.');
    const flags=zip.readUInt16LE(pos+8), method=zip.readUInt16LE(pos+10), crc=zip.readUInt32LE(pos+16);
    const compressed=zip.readUInt32LE(pos+20), size=zip.readUInt32LE(pos+24), nameSize=zip.readUInt16LE(pos+28);
    const next=pos+46+nameSize+zip.readUInt16LE(pos+30)+zip.readUInt16LE(pos+32), offset=zip.readUInt32LE(pos+42);
    if(next>end) throw new Error('Invalid TWIC ZIP entry.');
    const name=zip.subarray(pos+46,pos+46+nameSize).toString('utf8');
    if(name===`twic${issue}.pgn`) {
      if(result || (flags&1) || ![0,8].includes(method) || size<1 || size>MAX_TWIC_BYTES || compressed>MAX_TWIC_ZIP_BYTES ||
         offset+30>pos || zip.readUInt32LE(offset)!==0x04034b50 || zip.readUInt16LE(offset+8)!==method)
        throw new Error('Unsupported TWIC ZIP entry.');
      const start=offset+30+zip.readUInt16LE(offset+26)+zip.readUInt16LE(offset+28);
      if(start+compressed>pos) throw new Error('Truncated TWIC ZIP entry.');
      const body=zip.subarray(start,start+compressed);
      result=method===0 ? Buffer.from(body) : inflateRawSync(body,{maxOutputLength:MAX_TWIC_BYTES});
      if(result.length!==size || crc32(result)!==crc) throw new Error('TWIC archive checksum failed.');
    }
    pos=next;
  }
  if(pos!==end || !result || !result.subarray(0,4096).includes(Buffer.from('[Event '))) throw new Error('TWIC archive has no valid PGN.');
  return result;
}
async function boundedDownload(url: string, limit: number, fetcher: typeof fetch) {
  const response=await fetcher(url, {signal:AbortSignal.timeout(45000), credentials:'omit', redirect:'error'});
  if(!response.ok || !response.body) throw new Error(`TWIC download failed (${response.status}).`);
  if(Number(response.headers.get('content-length'))>limit) { await response.body.cancel(); throw new Error('TWIC download is too large.'); }
  const reader=response.body.getReader(), parts:Buffer[]=[]; let size=0;
  try {
    for(;;) {
      const part=await reader.read(); if(part.done) break;
      size+=part.value.length; if(size>limit) throw new Error('TWIC download is too large.');
      parts.push(Buffer.from(part.value));
    }
  } catch(error) { await reader.cancel().catch(()=>{}); throw error; }
  finally {reader.releaseLock();}
  return Buffer.concat(parts);
}
export async function fetchTwicIssues(fetcher = fetch, url = TWIC_SOURCE) {
  return twicIssues((await boundedDownload(url, 2 * 1024 * 1024, fetcher)).toString('utf8'));
}
export function fetchTwicZip(issue: number, fetcher = fetch) {
  return boundedDownload(`https://theweekinchess.com/zips/twic${issue}g.zip`, MAX_TWIC_ZIP_BYTES, fetcher);
}
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
async function atomicFile(path:string, bytes:string|Buffer) {
  const tmp=`${path}.${randomUUID()}.tmp`; await writeFile(tmp,bytes); await rename(tmp,path);
}
export class TwicSource {
  private flight?: Promise<TwicManifest>;
  constructor(readonly directory:string, private fetcher=fetch, private now=()=>Date.now()) {}
  private async cached():Promise<TwicManifest|undefined> {
    try {
      const info=validateTwicManifest(JSON.parse(await readFile(join(this.directory,'latest.json'),'utf8')));
      const file=join(this.directory,info.file);
      if((await stat(file)).size!==info.bytes) return;
      if(hash(await readFile(file))!==info.sha256) return;
      return info;
    } catch { return; }
  }
  latest() {
    return this.flight ||= this.update().finally(()=>{this.flight=undefined;});
  }
  private async update() {
    const cached=await this.cached();
    if(cached && this.now()-cached.checkedAt>=0 && this.now()-cached.checkedAt<CHECK_INTERVAL) return cached;
    try {
      const [latest]=await fetchTwicIssues(this.fetcher);
      if(cached && latest.issue<cached.issue) throw new Error('TWIC returned an older issue than the saved copy.');
      await mkdir(this.directory,{recursive:true});
      let info:TwicManifest;
      if(cached?.issue===latest.issue) info={...cached,checkedAt:this.now(),stale:false};
      else {
        const zip=await fetchTwicZip(latest.issue,this.fetcher);
        const pgn=unpackTwic(zip,latest.issue);
        info={format:1,...latest,file:`twic${latest.issue}.pgn`,bytes:pgn.length,sha256:hash(pgn),source:TWIC_SOURCE,checkedAt:this.now()};
        await atomicFile(join(this.directory,info.file),pgn);
      }
      await atomicFile(join(this.directory,'latest.json'),JSON.stringify(info));
      return info;
    } catch(error) {
      if(cached) return {...cached,stale:true};
      throw error;
    }
  }
}
