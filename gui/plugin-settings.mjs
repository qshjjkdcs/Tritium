import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { validInbox, verify, directPolicy } from './submission.mjs';

const dir = process.env.DEUTERIUM_PRIVATE_DIR || join(homedir(), '.tritium', 'deuterium');
// Do not forward the ingest credential to the browser launcher or UCI children.
const ingestToken=process.env.DEUTERIUM_INGEST_TOKEN;
delete process.env.DEUTERIUM_INGEST_TOKEN;
const settings = join(dir,'settings.json');
const receipts = join(dir,'receipts');
let session = null;
const options = [{ value:'off', label:'Game data sharing - Off' },
  { value:'session', label:'On for this session' }, { value:'on', label:'On - remember on this device' }];

function write(file, data) {
  const temp = file+'.'+randomUUID();
  try {
    writeFileSync(temp, JSON.stringify(data), {mode:0o600, flag:'wx'});
    renameSync(temp,file);
  } finally { try { unlinkSync(temp); } catch {} }
}

export function destination() {
  const endpoint = process.env.DEUTERIUM_ENDPOINT;
  if (endpoint) {
    if (!ingestToken || ingestToken.length<32) throw Error('Missing ingest credential');
    const u = new URL(endpoint);
    if (u.protocol!=='https:' || u.username || u.password || u.hash || u.search || u.pathname!=='/v1/games')
      throw Error('Invalid dedicated endpoint');
    return {type:'https', address:u.href, policy:directPolicy};
  }
  let address=process.env.DEUTERIUM_INBOX;
  if (!address) {
    try { address=readFileSync(join(dir,'inbox.txt'),'utf8').trim(); }
    catch (e) { if (e.code!=='ENOENT') throw e; }
  }
  if (address && !validInbox(address)) throw Error('Invalid inbox');
  return {type:'email',address:address||''};
}

function active() {
  const target = JSON.stringify(destination());
  try {
    const saved=JSON.parse(readFileSync(settings,'utf8'));
    if (saved.target!==target) return null;
    if (saved.mode==='session' && session?.nonce===saved.nonce) return session;
    if (saved.mode==='on' && typeof saved.id==='string') return saved;
  } catch (e) { if (e.code!=='ENOENT') throw e; }
  return null;
}

function slips() {
  try { return JSON.parse(readFileSync(receipts,'utf8')); }
  catch (e) { if (e.code==='ENOENT') return []; throw e; }
}

export function controls() {
  try {
    const target=destination();
    const access=active();
    return {options, value:access?.mode||'off', revision:access?.nonce, target,
      receipts:slips().filter(s=>s.endpoint===target.address).map(({id,status})=>({id,status}))};
  } catch {return {options, value:'off', error:'Cannot read private settings. Sharing unavailable.'};}
}

let busy=false;
export async function pluginRequest(b) {
  if (b.action==='set') {
    if (!options.some(o=>o.value===b.value) || (b.value!=='off' && b.consent!==true)) throw Error('Invalid choice');
    session=null;
    mkdirSync(dir,{recursive:true,mode:0o700});
    if (b.value==='off') {
      try { unlinkSync(settings); } catch(e) { if(e.code!=='ENOENT') throw e; }
    } else {
      const target=JSON.stringify(destination());
      if (target!==JSON.stringify(b.target)) throw Error('Destination changed');
      const next={mode:b.value,target,nonce:randomUUID(),id:randomUUID()};
      if (next.mode==='session') {
        session=next;
        write(settings,{mode:next.mode,target,nonce:next.nonce});
      } else write(settings,next);
    }
    return controls();
  }
  const target=destination();
  if (JSON.stringify(b.target)!==JSON.stringify(target)) throw Error('Destination changed');
  if (b.action==='email' && target.type==='email' && b.consent===true && active())
    return {testerId:active().id};
  if (target.type!=='https'||busy) throw Error('Unavailable');
  busy=true;
  try {
    const rows=slips();
    const headers={'Content-Type':'application/json'};
    let slip, method, payload;
    if (b.action==='submit' && b.consent===true) {
      const token=ingestToken;
      if (!token || token.length<32) throw Error('Missing authorization');
      const embedded=new URL('../tools/node_modules/chess.js/dist/esm/chess.mjs',import.meta.url);
      const {Chess}=existsSync(embedded) ? await import(embedded.href) : await import('../tools/node_modules/chess.js/dist/cjs/chess.js');
      const access=active();
      if (!access || access.nonce!==b.revision) throw Error('Sharing off');
      const data=verify(Chess,{...b.data,testerId:access.id},directPolicy);
      slip=rows.find(s=>s.id===data.submissionId);
      if (!slip) {
        slip={id:data.submissionId,secret:randomUUID(),endpoint:target.address,status:'unconfirmed'};
        rows.push(slip);
        write(receipts,rows); // retain withdrawal authority even on a lost response
      }
      if (slip.endpoint!==target.address) throw Error('Wrong endpoint');
      headers.Authorization='Bearer '+token;
      method='POST';
      payload={data,secret:slip.secret};
    } else if (b.action==='delete' && b.confirm===true) {
      slip=rows.find(s=>s.id===b.id && s.endpoint===target.address);
      if (!slip) throw Error('Unknown receipt');
      method='DELETE';
      payload={submissionId:slip.id,secret:slip.secret};
    } else throw Error('Explicit action required');
    const response=await fetch(target.address,{method,headers,body:JSON.stringify(payload),
      redirect:'error',signal:AbortSignal.timeout(15000)});
    const ack=await response.json();
    if (!response.ok || ack.submissionId!==slip.id || ack.status!==(method==='POST'?'received':'deleted'))
      throw Error('Unconfirmed');
    if(method==='POST') slip.status='received';
    else rows.splice(rows.indexOf(slip),1);
    write(receipts,rows);
    return {status:ack.status,submissionId:slip.id};
  } finally {busy=false;}
}
