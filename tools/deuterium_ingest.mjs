// Run on a dedicated host with a separate private data directory.
import { createServer } from 'node:https';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Chess } from 'chess.js';
import { verify, directPolicy } from '../gui/submission.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function receiver({key,cert,dir,token}) {
  if (!token || token.length<32 || !isAbsolute(dir)) throw Error('Require private storage and an ingest token');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(join(dir,'deuterium.sqlite'));
  db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY, proof TEXT, payload TEXT)');
  const server=createServer({key,cert,minVersion:'TLSv1.2'},async(req,res)=>{
    function reply(code,data={}) {
      res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});
      res.end(JSON.stringify(data));
    }
    try {
      if (req.url!=='/v1/games' || !['POST','DELETE'].includes(req.method)) return reply(404);
      const upload=req.method==='POST';
      if (upload && req.headers.authorization!=='Bearer '+token) return reply(403);
      if (req.headers['content-type']!=='application/json') return reply(415);
      const chunks=[];
      let size=0;
      for await (const chunk of req) {
        if ((size+=chunk.length)>32768) return reply(413);
        chunks.push(chunk);
      }
      const body=JSON.parse(Buffer.concat(chunks));
      const id=upload?body.data?.submissionId:body.submissionId;
      if (typeof body.secret!=='string'||!uuid.test(body.secret)||typeof id!=='string'||!uuid.test(id)) return reply(400);
      const proof=createHash('sha256').update(body.secret).digest('hex');
      if (upload) {
        const clean=verify(Chess,body.data,directPolicy);
        if (clean.record.ending==='declared result') return reply(400);
        const payload=JSON.stringify(clean);
        db.prepare('INSERT OR IGNORE INTO games VALUES (?,?,?)').run(id,proof,payload);
        const row=db.prepare('SELECT * FROM games WHERE id=?').get(id);
        if (row.proof!==proof || row.payload!==payload) return reply(409);
      } else {
        // Tombstones prevent a delayed retry from restoring withdrawn data.
        db.prepare('INSERT OR IGNORE INTO games VALUES (?,?,NULL)').run(id,proof);
        if (!db.prepare('UPDATE games SET payload=NULL WHERE id=? AND proof=?').run(id,proof).changes)
          return reply(403);
      }
      reply(200,{submissionId:id,status:upload?'received':'deleted'});
    } catch {reply(400);}
  });
  server.requestTimeout=15000;
  server.once('close',()=>db.close());
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  if (process.argv[2]==='--verify-email') {
    const data=verify(Chess,JSON.parse(readFileSync(process.argv[3],'utf8')));
    console.log('Validated',data.submissionId,data.record.plies,'plies');
  } else {
    const e=process.env;
    receiver({key:readFileSync(e.DEUTERIUM_KEY),cert:readFileSync(e.DEUTERIUM_CERT),
      dir:e.DEUTERIUM_STORAGE,token:e.DEUTERIUM_INGEST_TOKEN})
      .listen(Number(e.PORT||8443),e.DEUTERIUM_BIND||'127.0.0.1');
  }
}
