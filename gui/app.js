// Tritium web GUI (M4) — board, moves, UCI engine control, settings.
import { positionCommand } from './position.mjs';
import { Chess } from '/vendor/chess.js';

const game = new Chess();
let selected = null;
let flipped = false;
let lastMove = null;
let engineRunning = false;
let optionDefs = [];
let busy = false;

const PIECES = { wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
                 bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚' };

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
  else if (game.inCheck()) s += ' — check';
  if (extra) s += ' — ' + extra;
  statusEl.textContent = s;
  fenEl.value = game.fen();
  movesEl.textContent = game.history().join(' ');
}


let donationOn = false;
let donatedThisGame = false;
let enginePlayed = false;
let humanPlayed = false;
let consentRevision = 0;

async function maybeDonateGame() {
  if (!donationOn || !enginePlayed || !humanPlayed || donatedThisGame || !game.isGameOver()) return;
  donatedThisGame = true;
  const revision = consentRevision;
  try {
    const r = await fetch('/api/donate/game', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pgn: game.pgn() }),
    }).then(x => x.json());
    if (revision === consentRevision) renderDonation(r);
  } catch {
    if (revision === consentRevision) renderDonation({ error: 'Unable to confirm game storage.' });
  }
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
      const promotion = 'q'; // auto-promote: no dropdown; Tritium handles promotion itself
      const m = game.move({ from: selected, to: sq, promotion });
      lastMove = m;
      humanPlayed = true;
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
    updateStatus('thinking…');
    const r = await fetch('/api/engine/go', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ position, depth }),
    }).then(res => res.json());
    if (r.error) throw new Error(r.error);
    evalEl.textContent = r.info || '';
    if (r.bestmove && r.bestmove !== '0000' && r.bestmove !== '(none)') {
      try { lastMove = game.move(r.bestmove); enginePlayed = true; }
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
    if (o.type === 'button' || !o.name || o.name === 'Elo') continue; // Elo is the slider above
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
  updateStatus('starting engine…');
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
    await pushElo();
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
  donatedThisGame = enginePlayed = humanPlayed = false; game.reset(); selected = null; lastMove = null; afterAnyMove();
});
document.getElementById('flip').addEventListener('click', () => { flipped = !flipped; renderBoard(); });
document.getElementById('stop').addEventListener('click', () => fetch('/api/engine/stop', { method: 'POST' }));
document.getElementById('load-fen').addEventListener('click', () => {
  if (busy) return;
  try {
    game.load(fenEl.value.trim());
    donatedThisGame = enginePlayed = humanPlayed = false;
    selected = null; lastMove = null; afterAnyMove();
  }
  catch (e) { updateStatus('invalid FEN'); }
});
document.getElementById('copy-fen').addEventListener('click', () => {
  fenEl.select(); document.execCommand('copy');
});

function renderVolunteer(s) {
  const el = document.getElementById('vol-status');
  if (!s || !s.running) {
    const c = s && s.coordinator ? ` · coordinator queued ${s.coordinator.queued} leased ${s.coordinator.leased} done ${s.coordinator.done} disputed ${s.coordinator.disputed}` : '';
    el.textContent = 'volunteer: stopped' + c;
    return;
  }
  el.textContent = `volunteer: ${s.paused ? 'paused' : 'running'} · cores ${s.budget.cores}/${s.budget.totalCores} · ${s.budget.percent}% duty · completed ${s.stats.completed} · queued ${s.coordinator.queued} done ${s.coordinator.done}`;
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

const consentBox = document.getElementById('donate-consent');
const clearGames = document.getElementById('clear-donations');
function renderDonation(s) {
  donationOn = s.consent === true;
  consentBox.checked = donationOn;
  document.getElementById('donate-status').textContent = s.error ||
    'Training data sharing ' + (donationOn ? 'on' : 'off') + ' / queued ' + s.queued;
}

async function syncConsent(consent) {
  ++consentRevision;
  donationOn = false;
  consentBox.disabled = clearGames.disabled = true;
  try {
    const r = consent === undefined ? await fetch('/api/donate/status')
      : await fetch('/api/donate/consent', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ consent }),
        });
    renderDonation(await r.json());
  } catch {
    renderDonation({ error: 'Cannot confirm sharing status. Reconnect and retry.' });
  } finally {
    consentBox.disabled = clearGames.disabled = false;
  }
}
consentBox.addEventListener('change', () => syncConsent(consentBox.checked));
clearGames.addEventListener('click', () => syncConsent(false));
syncConsent();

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
      await pushElo();
    }
  } catch { /* offline page: the board still works */ }
  renderBoard();
  updateStatus();
}
init();

// Optional plugins section (Deuterium etc.): the server scans plugins/*/package.json.
async function loadPlugins() {
  const el = document.getElementById('plugins-list');
  if (!el) return;
  try {
    const list = await fetch('/api/plugins').then(r => r.json());
    el.innerHTML = '';
    if (!Array.isArray(list) || !list.length) { el.textContent = 'No optional plugins installed.'; return; }
    for (const p of list) {
      const card = document.createElement('div');
      card.className = 'plugin';
      const head = document.createElement('div');
      const nm = document.createElement('span'); nm.className = 'plugin-name'; nm.textContent = p.name || p.id;
      const ver = document.createElement('span'); ver.className = 'plugin-version'; ver.textContent = p.version ? 'v' + p.version : '';
      head.appendChild(nm); head.appendChild(ver); card.appendChild(head);
      const desc = document.createElement('div'); desc.className = 'plugin-desc'; desc.textContent = p.description || ''; card.appendChild(desc);
      const hint = document.createElement('div'); hint.className = 'plugin-hint';
      hint.textContent = p.command ? 'CLI: ' + p.command : (p.kind || 'optional plugin');
      card.appendChild(hint);
      el.appendChild(card);
    }
  } catch { el.textContent = 'Plugin list unavailable.'; }
}
loadPlugins();

// Elo adjuster: sends the engine's 'Elo' UCI option through the existing endpoint.
const eloRange = document.getElementById('elo');
const eloValue = document.getElementById('elo-value');
function showElo() {
  if (eloRange && eloValue) eloValue.textContent = Number(eloRange.value) >= 2800 ? '2800 — full strength' : 'target ' + eloRange.value;
}
if (eloRange) {
  eloRange.addEventListener('input', showElo);
  eloRange.addEventListener('change', async () => {
    if (!engineRunning) { updateStatus('Elo adjuster: start the engine first'); return; }
    try {
      const r = await fetch('/api/engine/option', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Elo', value: eloRange.value }) });
      updateStatus(r.ok ? 'Elo adjuster applied: ' + (Number(eloRange.value) >= 2800 ? 'full strength' : eloRange.value) : 'Elo option not supported by this engine');
    } catch (e) { updateStatus('Elo adjuster: ' + e.message); }
  });
  showElo();
}

// Feedback: built into the exe (no extra files). POST /api/feedback -> mailto to Evan (or HTTPS if configured).
const fbBtn = document.getElementById('send-feedback');
if (fbBtn) fbBtn.addEventListener('click', async () => {
  const box = document.getElementById('feedback-text');
  const st = document.getElementById('feedback-status');
  const message = box.value.trim();
  if (!message) { st.textContent = 'Write something first.'; return; }
  try {
    const r = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) }).then(x => x.json());
    if (r.error) { st.textContent = 'Feedback: ' + r.error; return; }
    if (r.mode === 'https') { st.textContent = 'Feedback sent.'; box.value = ''; }
    else if (r.mailto) { window.location.href = r.mailto; st.textContent = 'Opening your email app to send the feedback to Evan…'; }
  } catch (e) { st.textContent = 'Feedback failed: ' + e.message; }
});

async function pushElo() {
  if (!engineRunning || typeof eloRange === 'undefined' || !eloRange) return;
  try { await fetch('/api/engine/option', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Elo', value: eloRange.value }) }); } catch {}
}