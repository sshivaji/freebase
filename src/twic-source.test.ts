import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { crc32, latestTwic, TwicSource, unpackTwic } from '../scripts/twic-source';
import { MAX_TWIC_BYTES, TWIC_SOURCE, validateTwicManifest } from './twic-manifest';

const pgn=Buffer.from('[Event "TWIC test"]\n[White "Test"]\n1.e4 e5 *\n');
function archive(issue=1666, method=8) {
  const name=Buffer.from(`twic${issue}.pgn`), body=method===8 ? deflateRawSync(pgn) : pgn;
  const local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(method,8);
  local.writeUInt32LE(crc32(pgn),14);local.writeUInt32LE(body.length,18);local.writeUInt32LE(pgn.length,22);local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,6);central.writeUInt16LE(method,10);
  central.writeUInt32LE(crc32(pgn),16);central.writeUInt32LE(body.length,20);central.writeUInt32LE(pgn.length,24);central.writeUInt16LE(name.length,28);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+body.length,16);
  return Buffer.concat([local,name,body,central,name,end]);
}
const row=(issue:number)=>`<tr><td>${issue}</td><td>2026-10-12</td><td>HTML</td><td><a href="https://theweekinchess.com/zips/twic${issue}g.zip">PGN</a></td><td>CBV</td><td>8,734</td></tr>`;
const directories:string[]=[];
async function directory() {const path=await mkdtemp(join(tmpdir(),'freebase-twic-'));directories.push(path);return path;}
afterEach(async()=>{await Promise.all(directories.splice(0).map(path=>rm(path,{recursive:true,force:true})));});

describe('TWIC source validation',()=> {
  it('finds the newest published PGN independently of row order',()=>{
    expect(latestTwic(row(1665)+row(1666)+row(1664))).toEqual({issue:1666,published:'2026-10-12',games:8734});
    expect(latestTwic(row(1581).replace('<tr>', '')).issue).toBe(1581);
    expect(()=>latestTwic('<html>maintenance</html>')).toThrow('recognizable');
    expect(()=>latestTwic(row(1666).replace('twic1666g.zip','twic1665g.zip'))).toThrow();
  });
  it('verifies CRC and extracts only the named PGN, stored or deflated',()=>{
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(unpackTwic(archive(),1666)).toEqual(pgn);
    expect(unpackTwic(archive(1666,0),1666)).toEqual(pgn);
    expect(()=>unpackTwic(archive(),1665)).toThrow('valid PGN');
    expect(()=>unpackTwic(archive().subarray(0,-1),1666)).toThrow();
    const bad=archive();const central=bad.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));
    bad.writeUInt32LE(0,central+16);
    expect(()=>unpackTwic(bad,1666)).toThrow('checksum');
    bad.writeUInt32LE(MAX_TWIC_BYTES+1,central+24);
    expect(()=>unpackTwic(bad,1666)).toThrow('Unsupported');
  });
  it('caches a verified personal copy and shares concurrent downloads',async()=>{
    let now=100000000;
    const fetcher=vi.fn(async(url:any)=>url===TWIC_SOURCE ? new Response(row(1666)) : new Response(new Uint8Array(archive())));
    const source=new TwicSource(await directory(),fetcher as typeof fetch,()=>now);
    const [a,b]=await Promise.all([source.latest(),source.latest()]);
    expect(a).toEqual(b);expect(fetcher).toHaveBeenCalledTimes(2);
    expect(validateTwicManifest(a)).toEqual(a);
    expect(await readFile(join(source.directory,a.file))).toEqual(pgn);
    await source.latest();expect(fetcher).toHaveBeenCalledTimes(2);
    now+=7*3600000;
    await source.latest();expect(fetcher).toHaveBeenCalledTimes(3); // Same issue: only recheck the archive page.
    now+=7*3600000;fetcher.mockRejectedValue(new Error('Offline'));
    expect((await source.latest()).stale).toBe(true);
    expect(JSON.parse(await readFile(join(source.directory,'latest.json'),'utf8')).stale).toBe(false);
  });
  it('keeps the old issue when a new archive is corrupt, then updates when it recovers',async()=>{
    let now=100000000, issue=1666, corrupt=false;
    const fetcher=vi.fn(async(url:any)=>url===TWIC_SOURCE ? new Response(row(issue)) : new Response(new Uint8Array(corrupt ? Buffer.from('bad zip') : archive(issue))));
    const source=new TwicSource(await directory(),fetcher as typeof fetch,()=>now);
    await source.latest();now+=7*3600000;issue=1667;corrupt=true;
    expect(await source.latest()).toMatchObject({issue:1666,stale:true});
    corrupt=false;expect(await source.latest()).toMatchObject({issue:1667});
    expect(await readFile(join(source.directory,'twic1666.pgn'))).toEqual(pgn);
  });
  it('reports first-download failure without publishing a manifest',async()=>{
    const dir=await directory();
    const source=new TwicSource(dir,async()=>new Response('Unavailable',{status:503}));
    await expect(source.latest()).rejects.toThrow('503');
    await expect(readFile(join(dir,'latest.json'))).rejects.toThrow();
  });
});
