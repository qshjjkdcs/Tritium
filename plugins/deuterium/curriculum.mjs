import { Chess } from 'chess.js';
import { createHash } from 'node:crypto';
import { positions } from './positions.mjs';
import { estimate } from './model.mjs';

const topics = ['finish','defend'];
const intervals = [1, 3, 7, 14, 30];
export const today = () => Math.floor(Date.now() / 86400000);
const find = id => positions.find(p => p.id === id);

// A hint, reveal or first miss resets the interval. No gain for retries.
export function state(entries, id) {
  let level = 0, due = null;
  for (const e of entries) {
    if (e.id !== id) continue;
    level = e.result === 'pass' ? Math.min(level + 1, intervals.length - 1) : 0;
    due = e.day + intervals[level];
  }
  return { level, due };
}

export function progress(entries = []) {
  return topics.map(topic => {
    const seen = new Set();
    const fresh = { pass:0, miss:0, assisted:0 };
    const repeat = { pass:0, miss:0, assisted:0 };
    for (const e of entries) {
      if (find(e.id).topic !== topic) continue;
      (seen.has(e.id) ? repeat : fresh)[e.result]++;
      seen.add(e.id);
    }
    return { topic, fresh, repeat };
  });
}

function queue(profile, day, pool = positions) {
  const history = profile.drills ?? [];
  const weights = {};
  for (const topic of topics) {
    const prior = estimate(profile.games, topic);
    const recent = history.filter(e => find(e.id).topic === topic).slice(-5);
    const difficult = recent.filter(e => e.result !== 'pass').length;
    weights[topic] = prior.risk + (prior.repeated ? 0.5 : 0) + difficult / (recent.length + 2);
  }
  const rows = pool.map(p => ({ ...p, ...state(history, p.id) }));
  const due = rows.filter(p => p.due !== null && p.due <= day)
    .sort((a,b) => a.due - b.due || weights[b.topic] - weights[a.topic]);
  const fresh = rows.filter(p => p.due === null).sort((a,b) => weights[b.topic] - weights[a.topic]);
  // A small daily set. Balance overdue practice with a new transfer probe.
  const used = history.filter(e => e.day === day).length;
  const selected = [];
  const other = fresh.findIndex(p => p.topic !== fresh[0].topic);
  if (other > 1) fresh.splice(1, 0, ...fresh.splice(other, 1));
  for (const p of [...due.slice(0,2), ...fresh, ...due.slice(2)]) {
    if (selected.length + used >= 3) break;
    selected.push(p);
  }
  return { selected, rows };
}

export function plan(profile, day = today(), alias = '', all = false, pool = positions) {
  const { selected, rows } = queue(profile, day, pool);
  const lessons = (all ? rows : selected).map(p => {
    const move = new Chess(p.fen).moves({ verbose:true }).find(m => solves(p, m));
    if (!move) throw new Error('Unsolvable drill');
    const attack = p.topic === 'finish';
    return { id:p.id, fen:p.fen, topic:p.topic, line:[move.san], exercise:p.hint,
      objective:attack ? 'Deliver checkmate in one move.' : 'Prevent checkmate on the next move.',
      kind:attack ? 'missed-mate' : 'allows-mate', prior:{ hint:'prompt' },
      reason:attack ? 'One mating move is shown.' : 'This move prevents immediate mate.',
      review:p.due !== null };
  });
  const days = rows.map(p => p.due).filter(n => n !== null && n > day);
  if (!lessons.length && rows.some(p => p.due === null || p.due <= day)) days.push(day+1);
  // Bind a result to this snapshot. This is a stale-file check, not authentication.
  const session = createHash('sha256').update(JSON.stringify([1, alias, day, profile, lessons.map(l => l.id)])).digest('hex');
  return { schema:1, day, session, lessons, next:days.length ? Math.min(...days) : null };
}

export function solves(p, m) {
  if (p.topic === 'finish') return m.san.endsWith('#');
  return !new Chess(m.after).moves().some(san => san.endsWith('#'));
}

export function record(profile, file, day = today(), alias = '') {
  const { session, lessons } = plan(profile, day, alias);
  if (file?.schema !== 1 || file.session !== session || !Array.isArray(file.attempts)
      || !file.attempts.length || file.attempts.length > lessons.length)
    throw new Error('Empty, stale or mismatched practice result');
  const seen = new Set();
  const batch = file.attempts.map(({ id, move, assisted }) => {
    const lesson = lessons.find(l => l.id === id);
    if (!lesson || seen.has(id) || typeof assisted !== 'boolean') throw new Error('Invalid drill attempt');
    seen.add(id);
    const played = new Chess(lesson.fen).moves({ verbose:true }).find(m => m.lan === move);
    if (!played && !(assisted && move === null)) throw new Error('Illegal drill move');
    const result = assisted ? 'assisted' : solves(lesson, played) ? 'pass' : 'miss';
    return { id, day, result };
  });
  return { ...profile, drills:[...(profile.drills ?? []), ...batch] };
}
