import { createServer } from 'node:http';
import { twicArchiveService } from './twic-catalog';

const serve = twicArchiveService();
createServer((request, response) => serve((request.url ?? '').slice(1), request, response))
  .listen(Number(process.env.FREEBASE_TWIC_PORT || 8763), '127.0.0.1');
