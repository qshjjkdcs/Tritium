import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { join,resolve } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Chess } from '../tools/node_modules/chess.js/dist/cjs/chess.js';
import { bundle, verify, directPolicy, completed } from '../gui/submission.mjs';

const game=new Chess();
for(const m of ['f3','e5','g4','Qh4#']) game.move(m);
const sample=()=>bundle(Chess,completed(game),'w',{consent:true,testerId:randomUUID(),submissionId:randomUUID()});
test('replay strips identifying headers, verifies result and recomputes tactical flags',()=>{
  const data=sample();
  assert.ok(!data.pgn.includes('White'));
  assert.deepEqual(verify(Chess,data).record.allowedMateInOne,[3]);
  assert.throws(()=>verify(Chess,{...data,extra:'private'}));
  assert.throws(()=>verify(Chess,{...data,pgn:data.pgn.replaceAll('0-1','1-0')}));
  data.record.checks.push(2);
  assert.throws(()=>verify(Chess,data));
});

function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'deuterium-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
async function gui(t,dir,env={}) {
  const child=spawn(process.execPath,['gui/server.mjs','--port','0'],{env:{...process.env,
    DEUTERIUM_PRIVATE_DIR:dir,DEUTERIUM_INBOX:'example@example.org',DEUTERIUM_ENDPOINT:'',
    TRITIUM_DONATIONS_FILE:join(dir,'queue'),...env}});
  t.after(async()=>{if(child.exitCode===null && !child.signalCode){child.kill();await once(child,'exit');}});
  const origin=(await once(child.stdout,'data'))[0].toString().match(/http:\/\/127.0.0.1:\d+/)[0];
  const get=async()=> (await (await fetch(origin+'/api/plugins')).json()).find(p=>p.id==='deuterium').settings;
  const {target}=await get();
  const post=(b,from=origin)=>fetch(origin+'/api/plugins/deuterium',{method:'POST',
    headers:{origin:from,'content-type':'application/json'},body:JSON.stringify({target,...b})});
  const set=async value=>(await post({action:'set',value,consent:true})).json();
  return {get,post,set};
}
test('sharing defaults off, requires consent, scopes persistence to destination and respects revocation',async t=>{
  const dir=temp(t);
  const a=await gui(t,dir);
  assert.equal((await a.get()).value,'off');
  assert.equal((await a.post({action:'set',value:'on'})).status,409);
  assert.equal((await a.post({action:'set',value:'on',consent:true},'http://example.org')).status,403);
  await a.set('on');
  const b=await gui(t,dir);
  assert.equal((await b.get()).value,'on');
  const other=await gui(t,dir,{DEUTERIUM_INBOX:'another@example.org'});
  assert.equal((await other.get()).value,'off');
  await b.set('session');
  assert.equal((await a.get()).value,'off');
  assert.ok((await b.post({action:'email',consent:true})).ok);
  await b.set('off');
  assert.equal((await b.post({action:'email',consent:true})).status,409);
});
test('direct TLS receipt, idempotence, stale consent, withdrawal after opt-out',async t=>{
  const dir=temp(t);
  const tls=process.env.TEST_TLS_DIR||dir;
  const key=resolve(tls,'key.pem'),cert=resolve(tls,'cert.pem');
  if(tls===dir) {
    try {execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-keyout',key,'-out',cert,'-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});}
    catch(e){if(e.code==='ENOENT')return t.skip('requires openssl or TEST_TLS_DIR');throw e;}
  }
  const {receiver}=await import('../tools/deuterium_ingest.mjs');
  const token=randomUUID();
  const server=receiver({key:readFileSync(key),cert:readFileSync(cert),dir,token});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const a=await gui(t,dir,{NODE_EXTRA_CA_CERTS:cert,DEUTERIUM_INGEST_TOKEN:token,
      DEUTERIUM_ENDPOINT:'https://127.0.0.1:'+server.address().port+'/v1/games'});
    const {revision}=await a.set('on');
    const data={...sample(),consent:directPolicy};
    const send=()=>a.post({action:'submit',consent:true,revision,data});
    assert.equal((await (await send()).json()).status,'received');
    assert.equal((await send()).status,200);
    assert.equal((await a.get()).receipts.length,1);
    await a.set('on');
    assert.equal((await send()).status,409);
    await a.set('off');
    assert.equal((await send()).status,409);
    assert.equal((await (await a.post({action:'delete',confirm:true,id:data.submissionId})).json()).status,'deleted');
    assert.deepEqual((await a.get()).receipts,[]);
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(join(dir,'deuterium.sqlite'),{readOnly:true});
    try {assert.equal(db.prepare('SELECT payload FROM games').get().payload,null);}
    finally {db.close();}
  } finally {server.closeAllConnections();await new Promise(done=>server.close(done));}
});

import { gameTracker } from '../gui/plugins.mjs';
test('auto-send once for new games only, never mixed sides, imported or changed consent',()=>{
  const sent=[];
  let access;
  const enabled=()=>({send:(pgn,side)=>sent.push([pgn,side])});
  const {resetTracking,trackMove}=gameTracker(()=>access);
  function play(actors,imported=false,toggle=false){
    resetTracking(imported);
    const board=new Chess();
    for(const [i,san] of game.history().entries()){
      if (toggle && i===2) access=enabled();
      const m=board.move(san);
      trackMove(board,m,actors[i]==='h');
      if (board.isGameOver()) trackMove(board,m,actors[i]==='h');
    }
  }
  play('hehe');
  play('hehe',false,true);
  play('hehe',true);
  play('hehe',false,true);
  play('heeh');
  play('hhhh');
  assert.deepEqual(sent,[]);
  play('hehe');
  play('eheh');
  assert.deepEqual(sent,[[completed(game),'w'],[completed(game),'b']]);
});
