import type { Plugin, Connect } from 'vite';
import { join } from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { twicArchiveService } from './twic-catalog';
import { TwicSource } from './twic-source';

/** Personal local downloads, using the existing Vite listener. No public proxy,
 * build output, credentials, arbitrary URLs, or separately running service. */
export function twicDownloads():Plugin {
  const archive = twicArchiveService();
  let prefix:string, directory:string, source:TwicSource;
  const middleware:Connect.NextHandleFunction=async(req,res,next)=> {
    const path=(req.url || '').split('?')[0];
    if(!path.startsWith(prefix)) return next();
    if(req.method!=='GET') {res.statusCode=405;res.end();return;}
    res.setHeader('Cache-Control','no-store');
    if(process.env.FREEBASE_TWIC==='0') {res.statusCode=204;res.end();return;}
    const file=path.slice(prefix.length);
    if (file === 'catalog.json' || file.endsWith('g.zip')) return archive(file,req,res);
    try {
      if(file==='latest.json') {
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify(await source.latest()));
      } else if(/^twic\d{1,6}\.pgn$/.test(file)) {
        const target=join(directory,file), info=await stat(target);
        res.setHeader('Content-Type','application/x-chess-pgn');
        res.setHeader('Content-Length',info.size);
        const stream=createReadStream(target);
        res.on('close',()=>stream.destroy());
        stream.on('error',()=>res.destroy());stream.pipe(res);
      } else {res.statusCode=404;res.end();}
    } catch(error) {
      res.statusCode=503;res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify({error:error instanceof Error ? error.message : 'TWIC is temporarily unavailable.'}));
    }
  };
  return {
    name:'freebase-local-twic',
    configResolved(config) {
      prefix=`${config.base}data/twic/`;
      directory=join(config.root,'.local-data','twic');
      source=new TwicSource(directory);
    },
    configureServer(server) {server.middlewares.use(middleware);},
    configurePreviewServer(server) {server.middlewares.use(middleware);},
  };
}
