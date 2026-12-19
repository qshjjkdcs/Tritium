// Tritium web GUI (M4) â€” board, moves, UCI engine control, settings.
import { positionCommand } from './position.mjs';
import { Chess } from '/vendor/chess.js';

const game = new Chess();
let selected = null;
let flipped = false;
let lastMove = null;
let engineRunning = false;
let optionDefs = [];
let busy = false;

const PIECES = { wp: 'â™™', wn: 'â™˜', wb: 'â™—', wr: 'â™–', wq: 'â™•', wk: 'â™”',
                 bp: 'â™Ÿ', bn: 'â™ž', bb: 'â™', br: 'â™œ', bq: 'â™›', bk: 'â™š' };

const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');
const evalEl = document.getElementById('eval');
const fenEl = document.getElementById('fen');
const movesEl = document.getElementById('move-list');

function renderBoard() {
  boardEl.innerHTML = '';
  const rows = game.board(); // [rank8..rank1][file a..h]
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const rr = flipped ? 7 - r : r;
      const cc = flipped ? 7 - c : c;
      const cell = rows[rr][cc];
      const sq = 'abcdefgh'[cc] + (8 - rr);
      const div = document.createElement('div');
      div.className = 'square ' + (((rr + cc) % 2 === 0) ? 'light' : 'dark');
      div.dataset.square = sq;
      if (cell) div.textContent = PIECES[cell.color + cell.type] || '';
      if (selected === sq) div.classList.add('selected');
      if (lastMove && (lastMove.from === sq || lastMove.to === sq)) div.classList.add('last');
      boardEl.appendChild(div);
    }
  }
}

function updateStatus(extra) {
  let s = (game.turn() === 'w' ? 'White' : 'Black') + ' to move';
  if (game.isCheckmate()) s = 'Checkmate';
  else if (game.isStalemate()) s = 'Stalemate';
  else if (game.isDraw()) s = 'Draw';
  else if (game.inCheck()) s += ' â€” check';
  if (extra) s += ' â€” ' + extra;
  statusEl.textContent = s;
  fenEl.value = game.fen();
  movesEl.textContent = game.history().join(' ');
}


let donationOn = false;
let donatedThisGame = false;

async function maybeDonateGame() {
  if (!donationOn || donatedThisGame || !game.isGameOver()) return;
  donatedThisGame = true;
  try {
    const r = await fetch('/api/donate/game', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pgn: game.pgn() }),
    }).then(x => x.json());
    if (r.queued !== undefined) renderDonation({ consent: donationOn, queued: r.queued });
  } catch {}
}
function afterAnyMove() {
  maybeDonateGame();
  renderBoard();
  updateStatus();
}

boardEl.addEventListener('click', e => {
  const sq = e.target.closest('.square')?.dataset.square;
  if (!sq || busy) return;
  if (selected) {
    try {
      const promotion = document.getElementById('promotion').value || 'q';
      const m = game.move({ from: selected, to: sq, promotion });
      lastMove = m;
      selected = null;
      afterAnyMove();
      maybeEngineReply();
      return;
    } catch { /* illegal move: fall through to selection */ }
  }
  const piece = game.get(sq);
  if (piece && piece.color === game.turn()) { selected = sq; renderBoard(); }
});

async function engineMove() {
  if (!engineRunning) { updateStatus('engine not started'); return; }
  if (busy) return;
  busy = true;
  let error = '';
  try {
    const position = positionCommand(game);
    const depth = Number(document.getElementById('depth').value) || 10;
    updateStatus('thinkingâ€¦');
    const r = await fetch('/api/engine/go', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ position, depth }),
    }).then(res => res.json());
    if (r.error) throw new Error(r.error);
    evalEl.textContent = r.info || '';
    if (r.bestmove && r.bestmove !== '0000' && r.bestmove !== '(none)') {
      try { lastMove = game.move(r.bestmove); }
      catch { error = 'engine returned illegal move ' + r.bestmove; }
    }
  } catch (e) {
    error = 'engine error: ' + e.message;
  } finally {
    busy = false;
    afterAnyMove();
    if (error) updateStatus(error);
  }
}

function maybeEngineReply() {
  const auto = document.getElementById('auto-reply').checked;
  if (auto && engineRunning && !busy && !game.isGameOver()) engineMove();
}

function parseOption(line) {
  const t = line.split(' ');
  const o = { name: '', type: '', def: '', min: null, max: null };
  for (let i = 1; i < t.length;) {
    if (t[i] === 'name') {
      let j = i + 1; const parts = [];
      while (j < t.length && t[j] !== 'type') parts.push(t[j++]);
      o.name = parts.join(' '); i = j;
    } else if (t[i] === 'type') { o.type = t[i + 1]; i += 2; }
    else if (t[i] === 'default') { o.def = t[i + 1]; i += 2; }
    else if (t[i] === 'min') { o.min = t[i + 1]; i += 2; }
    else if (t[i] === 'max') { o.max = t[i + 1]; i += 2; }
    else i++;
  }
  return o;
}

function renderSettings() {
  const el = document.getElementById('settings');
  el.innerHTML = '';
  for (const o of optionDefs) {
    if (o.type === 'button' || !o.name) continue;
    const label = document.createElement('label');
    label.textContent = o.name;
    el.appendChild(label);
    let input = document.createElement('input');
    if (o.type === 'check') { input.type = 'checkbox'; input.checked = o.def === 'true'; }
    else if (o.type === 'spin') { input.type = 'number'; input.value = o.def; input.min = o.min; input.max = o.max; }
    else { input.type = 'text'; input.value = o.def || ''; }
    input.dataset.opt = o.name;
    input.dataset.type = o.type;
    el.appendChild(input);
  }
}

async function applySettings() {
  for (const input of document.querySelectorAll('#settings input[data-opt]')) {
    const value = input.dataset.type === 'check' ? (input.checked ? 'true' : 'false') : input.value;
    const response = await fetch('/api/engine/option', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: input.dataset.opt, value }),
    });
    if (!response.ok) return updateStatus('settings interrupted: ' + (await response.json()).error);
  }
  updateStatus('settings applied');
}

document.getElementById('start-engine').addEventListener('click', async () => {
  const path = document.getElementById('engine-path').value;
  updateStatus('starting engineâ€¦');
  try {
    const r = await fetch('/api/engine/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(path ? { path } : {}),
    }).then(res => res.json());
    if (r.error) throw new Error(r.error);
    engineRunning = true;
    document.getElementById('engine-status').textContent = 'engine: ' + (r.name || 'Tritium');
    optionDefs = (r.options || []).map(parseOption).filter(o => o.name);
    renderSettings();
    updateStatus('engine ready');
  } catch (e) {
    engineRunning = false;
    updateStatus('start failed: ' + e.message);
  }
});

document.getElementById('apply-settings').addEventListener('click', applySettings);
document.getElementById('engine-move').addEventListener('click', engineMove);
document.getElementById('new-game').addEventListener('click', () => {
  if (busy) return;
  donatedThisGame = false; game.reset(); selected = null; lastMove = null; afterAnyMove();
});
document.getElementById('flip').addEventListener('click', () => { flipped = !flipped; renderBoard(); });
document.getElementById('stop').addEventListener('click', () => fetch('/api/engine/stop', { method: 'POST' }));
document.getElementById('load-fen').addEventListener('click', () => {
  if (busy) return;
  donatedThisGame = false; try { game.load(fenEl.value.trim()); selected = null; lastMove = null; afterAnyMove(); }
  catch (e) { updateStatus('invalid FEN'); }
});
document.getElementById('copy-fen').addEventListener('click', () => {
  fenEl.select(); document.execCommand('copy');
});

function renderVolunteer(s) {
  const el = document.getElementById('vol-status');
  if (!s || !s.running) {
    const c = s && s.coordinator ? ` Â· coordinator queued ${s.coordinator.queued} leased ${s.coordinator.leased} done ${s.coordinator.done} disputed ${s.coordinator.disputed}` : '';
    el.textContent = 'volunteer: stopped' + c;
    return;
  }
  el.textContent = `volunteer: ${s.paused ? 'paused' : 'running'} Â· cores ${s.budget.cores}/${s.budget.totalCores} Â· ${s.budget.percent}% duty Â· completed ${s.stats.completed} Â· queued ${s.coordinator.queued} done ${s.coordinator.done}`;
}

async function volunteerPost(pathname, bodyObj) {
  const r = await fetch(pathname, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj || {}),
  }).then(res => res.json());
  if (r.error) { updateStatus('volunteer: ' + r.error); return r; }
  renderVolunteer(r);
  return r;
}

document.getElementById('vol-start').addEventListener('click', async () => {
  if (!document.getElementById('vol-consent').checked) {
    updateStatus('volunteer: tick the consent checkbox first');
    return;
  }
  const cores = Number(document.getElementById('vol-cores').value) || 1;
  const percent = Number(document.getElementById('vol-percent').value) || 100;
  await volunteerPost('/api/volunteer/start', { consent: true, cores, percent });
});
document.getElementById('vol-pause').addEventListener('click', () => volunteerPost('/api/volunteer/pause'));
document.getElementById('vol-resume').addEventListener('click', () => volunteerPost('/api/volunteer/resume'));
document.getElementById('vol-stop').addEventListener('click', () => volunteerPost('/api/volunteer/stop'));
document.getElementById('vol-seed').addEventListener('click', () => volunteerPost('/api/volunteer/seed', { count: 4 }));

setInterval(async () => {
  try { renderVolunteer(await fetch('/api/volunteer/status').then(r => r.json())); } catch {}
}, 1000);

function renderDonation(s) {
  donationOn = !!s.consent;
  const el = document.getElementById('donate-status');
  const cb = document.getElementById('donate-consent');
  if (el) el.textContent = s.consent ? ('training data sharing: on · queued ' + s.queued) : 'training data sharing: off';
  if (cb && document.activeElement !== cb) cb.checked = !!s.consent;
}
async function refreshDonation() {
  try { renderDonation(await fetch('/api/donate/status').then(r => r.json())); } catch {}
}
document.getElementById('donate-consent').addEventListener('change', async (e) => {
  const r = await fetch('/api/donate/consent', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ consent: e.target.checked }),
  }).then(x => x.json());
  renderDonation(r);
});
refreshDonation();

async function init() {
  try {
    const s = await fetch('/api/status').then(r => r.json());
    if (!document.getElementById('engine-path').value) document.getElementById('engine-path').value = s.engineDefault || '';
    document.getElementById('engine-status').textContent = s.running
      ? 'engine: ' + (s.name || 'running') : 'engine: not started';
    if (s.running) {
      engineRunning = true;
      optionDefs = (s.options || []).map(parseOption).filter(o => o.name);
      renderSettings();
    }
  } catch { /* offline page: the board still works */ }
  renderBoard();
  updateStatus();
}
init();
