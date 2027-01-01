// Tritium local web GUI (M4): Node HTTP server (no external dependencies).
//
//   node gui/server.mjs [--port 8765] [--engine path/to/Tritium(.exe)]
//
// Serves gui/index.html, app.js, style.css and the chess.js ESM build
// (from tools/node_modules) and exposes a tiny JSON API that drives a single
// UCI engine process (start, setoption, go, stop, quit).
import { controls, pluginRequest } from './plugin-settings.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, readdirSync, appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { VolunteerCoordinator } from '../tools/volunteer.mjs';
import { VolunteerWorker } from '../tools/volunteer_worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function listPlugins() {
  const dir = path.join(ROOT, 'plugins');

  const out = [];
  const fallback = { deuterium: 'Optional human-chess training plugin: two calibration games, training games and post-game analysis.' };
  for (const id of existsSync(dir) ? readdirSync(dir) : []) {
    const pj = path.join(dir, id, 'package.json');
    if (!existsSync(pj)) continue;
    try {
      const p = JSON.parse(readFileSync(pj, 'utf8'));
      out.push({ id, name: p.name || id, version: p.version || '', description: p.description || fallback[id] || '',
        command: 'node plugins/' + id + '/cli.mjs --help' });
    } catch { /* skip broken plugin manifests */ }
  }
  // The embedded build includes the game record exporter, not the separate coach CLI.
  if (!out.some(p=>p.id==='deuterium') && existsSync(path.join(__dirname,'submission.mjs')))
    out.push({id:'deuterium',name:'Deuterium',kind:'Built-in submission module',description:'Completed game records. Full coaching installs separately.'});
  return out.map(p=>({...p, settings:p.id==='deuterium' ? controls() :
    {value:'compact',options:[{value:'compact',label:'Compact view'},{value:'details',label:'Show details'}]}}));
}
const argv = process.argv.slice(2);
let port = Number(process.env.PORT || 8765);
let engineDefault = process.platform === 'win32' ? path.join(ROOT, 'Tritium.exe') : path.join(ROOT, 'Tritium');
let openAfterStart = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--port') port = Number(argv[++i]);
  else if (argv[i] === '--engine') engineDefault = argv[++i];
  else if (argv[i] === '--open') openAfterStart = true;
}

// Existing owner inbox for the interim email pilot only.
const ownerInbox='cymevan@gmail.com';
if (!process.env.DEUTERIUM_INBOX && !process.env.DEUTERIUM_ENDPOINT)
  process.env.DEUTERIUM_INBOX=ownerInbox;

class Engine {
  constructor() {
    this.proc = null;
    this.buf = '';
    this.queue = [];
    this.waiters = [];
    this.options = [];
    this.name = null;
  }
  start(command) {
    this.quit();
    this.queue = [];
    this.buf = '';
    this.proc = spawn(command, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', chunk => {
      this.buf += chunk;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) { this.queue.push(line); this._drain(); }
      }
    });
    this.proc.stderr.on('data', () => {});
    this.proc.on('exit', () => { this.proc = null; });
  }
  _drain() {
    while (this.waiters.length && this.queue.length) this.waiters.shift()(this.queue.shift());
  }
  nextLine(timeoutMs = 30000) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(wrapped);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error('engine timeout'));
      }, timeoutMs);
      const wrapped = v => { clearTimeout(timer); resolve(v); };
      this.waiters.push(wrapped);
    });
  }
  send(cmd) { if (this.proc) this.proc.stdin.write(cmd + '\n'); }
  async startAndInit(command) {
    this.start(command);
    this.send('uci');
    const options = [];
    for (;;) {
      const line = await this.nextLine();
      if (line === 'uciok') break;
      if (line.startsWith('option ')) options.push(line);
      else if (line.startsWith('id name ')) this.name = line.slice(8);
    }
    this.options = options;
    this.send('isready');
    for (;;) { if ((await this.nextLine()) === 'readyok') break; }
    return { name: this.name, options };
  }
  async go(positionCmd, depth, movetime) {
    if (!this.proc) throw new Error('engine not running');
    if (typeof positionCmd !== 'string' || /[\r\n]/.test(positionCmd)
        || !/^position (?:startpos(?: moves .+)?|fen .+)$/.test(positionCmd))
      return { error: 'invalid position command' };

    if (depth != null && (!Number.isSafeInteger(depth) || depth < 1))
      return { error: 'invalid depth' };
    if (movetime != null && (!Number.isSafeInteger(movetime) || movetime < 0))
      return { error: 'invalid movetime' };

    // A rejected FEN leaves the old board in place. Read the diagnostic and
    // drain through readyok before deciding whether this search can start.
    this.send(positionCmd);
    this.send('isready');
    let rejected = false;
    for (;;) {
      const line = await this.nextLine();
      if (line === 'readyok') break;
      if (line.startsWith('info string invalid ')) rejected = true;
    }
    if (rejected) return { error: 'invalid position' };
    let cmd = 'go';
    if (depth) cmd += ' depth ' + depth;
    else if (movetime != null) cmd += ' movetime ' + movetime;
    else cmd += ' depth 10';
    this.send(cmd);
    if (this.stopRequested) this.send('stop');
    let lastInfo = null;
    for (;;) {
      const line = await this.nextLine(movetime ? movetime + 15000 : 60000);
      if (line.startsWith('info string invalid ')) return { error: line.slice(12) };
      // Windows emits pilot telemetry immediately before bestmove.
      if (/^info (?!string ).*\bscore (?:cp|mate) -?\d+\b/.test(line)) lastInfo = line;
      else if (line.startsWith('bestmove ')) {
        return { bestmove: line.split(/\s+/)[1], info: lastInfo };
      }
    }
  }
  quit() {
    if (!this.proc) return;
    try { this.proc.stdin.write('quit\n'); } catch {}
    const p = this.proc;
    this.proc = null;
    setTimeout(() => { try { p.kill(); } catch {} }, 500).unref();
  }
}

const engine = new Engine();
let streamBusy = false;

// Volunteer compute (M11): opt-in only; the worker runs whitelisted tasks
// with a CPU budget (cores = concurrent loops, percent = duty-cycle cap).
const volunteerCoordinator = new VolunteerCoordinator({ leaseMs: 15000 });
let volunteer = null;
// Opt-in training-data donation (default OFF): consent must be explicit.
import { parseQueue } from '../tools/donation_queue.mjs';
let needsSeparator = false;
let donationConsent = false;
let queued = 0;
let queueError = '';
const donationFile = process.env.TRITIUM_DONATIONS_FILE || path.join('data', 'donations.jsonl');
try {
  const text = readFileSync(donationFile, 'utf8');
  queued = parseQueue(text).length;
  needsSeparator = text.length > 0 && !text.endsWith('\n');

} catch (err) {
  if (err.code !== 'ENOENT') queueError = 'Cannot read the local game queue. Check the file before clearing it.';
}

function donationStatus() {
  return { consent: donationConsent, queued: queueError ? null : queued,
    ...(queueError && { error: queueError }) };
}

function volunteerStatus() {
  const base = volunteer
    ? volunteer.snapshot()
    : { workerId: null, running: false, paused: false, budget: null, stats: null };
  return { ...base, coordinator: volunteerCoordinator.summary() };
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

async function body(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

const STATIC = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/position.mjs': ['position.mjs', 'text/javascript'],
  '/submission.mjs': ['submission.mjs','text/javascript'],
  '/plugins.mjs': ['plugins.mjs','text/javascript'],
  '/share-panel.mjs': ['share-panel.mjs','text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

const server = http.createServer(async (req, res) => {
  let ownsStream = false;
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/vendor/chess.js') {
      const p = path.join(ROOT, 'tools', 'node_modules', 'chess.js', 'dist', 'esm', 'chess.js');
      const text = await readFile(existsSync(p) ? p : p.replace(/chess\.js$/, 'chess.mjs'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(text);
    }
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      const text = await readFile(path.join(__dirname, file), 'utf8');
      res.writeHead(200, { 'Content-Type': type });
      return res.end(text);
    }
    if (url.pathname === '/api/status') {
      return json(res, 200, {
        running: !!engine.proc, name: engine.name, options: engine.options,
        engineDefault, exists: existsSync(engineDefault),
      });
    }
    // Only one request can consume this engine's stdout at a time.
    // Stop remains available while the search request owns the stream.
    if (req.method === 'POST' && /^\/api\/engine\/(start|go|newgame|option|quit)$/.test(url.pathname)) {
      if (streamBusy) return json(res, 409, { error: 'engine busy' });
      streamBusy = ownsStream = true;
      engine.stopRequested = false;
    }
    if (url.pathname === '/api/engine/start' && req.method === 'POST') {
      const b = await body(req);
      const command = b.path || engineDefault;
      const r = await engine.startAndInit(command);
      return json(res, 200, { ok: true, ...r });
    }
    if (url.pathname === '/api/engine/option' && req.method === 'POST') {
      const b = await body(req);
      engine.send('setoption name ' + b.name + ' value ' + b.value);
      engine.send('isready');
      for (;;) { if ((await engine.nextLine()) === 'readyok') break; }
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/engine/go' && req.method === 'POST') {
      const b = await body(req);
      const r = await engine.go(b.position, b.depth, b.movetime);
      if (r.error) return json(res, 400, r);
      return json(res, 200, { ok: true, ...r });
    }
    if (url.pathname === '/api/engine/stop' && req.method === 'POST') {
      engine.stopRequested = true;
      engine.send('stop');
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/engine/newgame' && req.method === 'POST') {
      engine.send('ucinewgame');
      engine.send('isready');
      for (;;) { if ((await engine.nextLine()) === 'readyok') break; }
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/engine/quit' && req.method === 'POST') {
      engine.quit();
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/donate/status') {
      return json(res, 200, donationStatus());
    }
    if (url.pathname === '/api/donate/consent' && req.method === 'POST') {
      const b = await body(req);
      if (typeof b.consent !== 'boolean') return json(res, 400, { error: 'consent (boolean) required' });
      if (b.consent && queueError) return json(res, 409, donationStatus());
      donationConsent = b.consent;
      if (!donationConsent) {
        // Stop collecting immediately, even when the filesystem is unavailable.
        try {
          writeFileSync(donationFile, '', { mode: 0o600 });
          queued = 0;
          needsSeparator = false;
          queueError = '';
        } catch {
          queueError = 'Sharing off. Could not clear queued games. Retry clearing the queue.';
          return json(res, 500, donationStatus());
        }
      }
      return json(res, 200, donationStatus());
    }
    if (url.pathname === '/api/donate/game' && req.method === 'POST') {
      const b = await body(req);
      if (!donationConsent) return json(res, 403, { error: 'consent required' });
      if (typeof b.pgn !== 'string' || !b.pgn.trim()) return json(res, 400, { error: 'pgn required' });
      if (b.pgn.length > 1000000) return json(res, 400, { error: 'pgn too large' });
      const rec = { at: new Date().toISOString(), pgn: b.pgn };
      try {
        appendFileSync(donationFile, (needsSeparator ? '\n' : '') + JSON.stringify(rec) + '\n', { mode: 0o600 });
      } catch {
        donationConsent = false;
        queueError = 'Save failed. Sharing off. Check the queue before clearing it.';
        return json(res, 500, donationStatus());
      }
      needsSeparator = false;
      queued++;
      return json(res, 200, { ok: true, ...donationStatus() });
    }
    if (url.pathname === '/api/volunteer/status') {
      return json(res, 200, volunteerStatus());
    }
    if (url.pathname === '/api/plugins' || url.pathname === '/api/plugins/deuterium') {
      res.setHeader('Cache-Control','no-store');
      const host=req.headers.host;
      if (!['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host))
        return json(res,403,{error:'Local access required'});
      if (req.method==='GET' && url.pathname==='/api/plugins') return json(res,200,listPlugins());
      if (req.method!=='POST' || url.pathname!=='/api/plugins/deuterium' ||
          req.headers.origin!=='http://'+host || req.headers['content-type']!=='application/json')
        return json(res,403,{error:'Use the local Plugins page'});
      try {
        let raw='';
        for await (const chunk of req) {
          raw+=chunk;
          if (raw.length>100000) return json(res,413,{error:'Too large'});
        }
        return json(res,200,await pluginRequest(JSON.parse(raw)));
      } catch { return json(res,409,{error:'Action unconfirmed. Refresh Plugins to check settings and receipts.'}); }
    }
    if (url.pathname === '/api/feedback' && req.method === 'POST') {
      const b = await body(req);
      const message = String(b.message || b.text || '').slice(0, 4000).trim();
      if (!message) return json(res, 400, { error: 'empty feedback' });
      if (process.env.TRITIUM_FEEDBACK_URL) {
        try {
          const r = await fetch(process.env.TRITIUM_FEEDBACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, source: 'tritium-gui', when: new Date().toISOString() }) });
          if (r.ok) return json(res, 200, { ok: true, mode: 'https' });
        } catch { /* fall through to mailto */ }
      }
      const mailto = 'mailto:'+ownerInbox+'?subject=' + encodeURIComponent('Tritium feedback') +
        '&body=' + encodeURIComponent(message);
      return json(res, 200, { ok: true, mode: 'mailto', mailto });
    }
    if (url.pathname === '/api/volunteer/seed' && req.method === 'POST') {
      const b = await body(req);
      const count = Math.max(1, Math.min(20, Number(b.count) || 4));
      const ids = [];
      for (let i = 0; i < count; i++)
        ids.push(volunteerCoordinator.submit({
          kind: 'hash-v1', payload: { iterations: 20000 + i * 5000, seed: i + 1 },
          replicas: Number(b.replicas) || 1,
        }));
      return json(res, 200, { ok: true, tasks: ids, coordinator: volunteerCoordinator.summary() });
    }
    if (url.pathname === '/api/volunteer/start' && req.method === 'POST') {
      const b = await body(req);
      if (b.consent !== true) return json(res, 400, { error: 'explicit consent required' });
      if (!volunteer) volunteer = new VolunteerWorker(volunteerCoordinator, {
        workerId: 'gui-worker', cores: b.cores || 1, percent: b.percent || 100,
      });
      else volunteer.setBudget(b.cores || 1, b.percent || 100);
      volunteer.start();
      return json(res, 200, volunteerStatus());
    }
    if (url.pathname === '/api/volunteer/stop' && req.method === 'POST') {
      if (volunteer) volunteer.stop();
      volunteer = null;
      return json(res, 200, volunteerStatus());
    }
    if (url.pathname === '/api/volunteer/pause' && req.method === 'POST') {
      if (volunteer) volunteer.pause();
      return json(res, 200, volunteerStatus());
    }
    if (url.pathname === '/api/volunteer/resume' && req.method === 'POST') {
      if (volunteer) volunteer.resume();
      return json(res, 200, volunteerStatus());
    }
    if (url.pathname === '/api/volunteer/config' && req.method === 'POST') {
      const b = await body(req);
      if (volunteer) volunteer.setBudget(b.cores || 1, b.percent || 100);
      return json(res, 200, volunteerStatus());
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 500, { error: String(e && e.message || e) });
  } finally {
    if (ownsStream) streamBusy = false;
  }
});

server.listen(port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`Tritium GUI: http://127.0.0.1:${actual}`);
  console.log(`Engine default: ${engineDefault} (${existsSync(engineDefault) ? 'found' : 'missing — build it first'})`);
  if (openAfterStart) {
    const url = `http://127.0.0.1:${actual}`;
    try {
      if (process.platform === 'win32')
        spawn(process.env.ComSpec || 'cmd', ['/c', 'start', '', url], { stdio: 'ignore', windowsHide: true }).unref();
      else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' }).unref();
      else spawn('xdg-open', [url], { stdio: 'ignore' }).unref();
    } catch { /* browser launch is best-effort; the URL is printed above */ }
  }
});
