// Offline fixed-sample comparison. The three arms play the same opponent.
// Engine A is always the arm being measured, even when it plays Black.
import { openingRoot, playLine } from './match_rules.mjs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const arms = ['conventional', 'incumbent', 'challenger'];
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const label = x => typeof x === 'string' && x.length && x === x.trim();
const positive = x => Number.isSafeInteger(x) && x > 0;
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function validatePlan(plan) {
  const { families, training, resources, opponent, policies, margin, maxPlies } = plan;
  check(digest(resources) && digest(opponent) && arms.every(a => digest(policies[a]))
    && new Set(arms.map(a => policies[a])).size === 3, 'missing or indistinct pins');
  check(positive(maxPlies) && Number.isFinite(margin) && margin >= 0 && margin < 1
    && positive(plan.maxLatencyUs) && positive(plan.maxMemoryMB), 'invalid limits');
  check(Array.isArray(training) && training.every(label) && Array.isArray(families)
    && families.length > 0, 'missing split');
  const seen = new Set(training), openings = new Set();
  for (const opening of plan.trainingOpenings ?? []) openings.add(openingRoot(opening));
  for (const { family, opening } of families) {
    check(label(family) && !seen.has(family), 'duplicate or training family');
    check(label(opening), 'invalid opening');
    const key = openingRoot(opening);
    check(!openings.has(key), 'repeated or training opening root');
    seen.add(family);
    openings.add(key);
  }
}

const penalty = n => Math.sqrt(2 * Math.log(40) / n);

// Fixed seed and frozen plan give a reproducible randomized block order.
// Each arm gets both colours before switching to the next arm.
export function schedule(plan) {
  validatePlan(plan);
  check(positive(plan.seed) && plan.seed <= 0xffffffff, 'expected positive uint32 seed');
  check(Array.isArray(plan.trainingOpenings)
    && plan.trainingOpenings.length === plan.training.length, 'missing training roots');
  let state = plan.seed;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }
  function shuffled(list) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; --i) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  const games = [];
  for (const {family, opening} of shuffled(plan.families)) {
    for (const arm of shuffled(arms)) {
      for (const aIsWhite of shuffled([true, false])) {
        games.push({ game: 'g' + games.length, family, opening, arm, aIsWhite,
          policy: plan.policies[arm], opponent: plan.opponent, resources: plan.resources });
      }
    }
  }
  const requiredDelta = plan.margin + penalty(plan.families.length);
  return { seed: plan.seed, requiredDelta, canClear: requiredDelta < 1, games };
}

// Simultaneous one-sided 95% lower bounds. Each observation is a
// challenger-minus-control family delta in [-1,1], never a single game.
function compare(pairs, arm) {
  const n = pairs.length;
  const mean = pairs.reduce((sum, p) => sum + (p.challenger - p[arm]), 0) / n;
  return { mean, lower: Math.max(-1, mean - penalty(n)) };
}

export async function assess(plan, records) {
  validatePlan(plan);
  check(Array.isArray(records) && records.length === 6 * plan.families.length,
    'expected six games per family');
  const scheduleVerified = plan.seed !== undefined || plan.trainingOpenings !== undefined;
  if (scheduleVerified) {
    const expected = schedule(plan).games;
    for (const [i, slot] of expected.entries()) {
      check(Object.keys(slot).every(key => records[i]?.[key] === slot[key]),
        'record differs from fixed schedule');
    }
  }
  const games = new Set(), slots = new Map();
  for (const r of records) {
    check(label(r.game) && !games.has(r.game), 'duplicate or missing game');
    games.add(r.game);
    check(arms.includes(r.arm) && typeof r.aIsWhite === 'boolean'
      && r.policy === plan.policies[r.arm] && r.opponent === plan.opponent
      && r.resources === plan.resources, 'arm or manifest mismatch');
    check(r.clockOk === true && positive(r.peakMemoryMB) && r.peakMemoryMB <= plan.maxMemoryMB
      && Number.isSafeInteger(r.maxLatencyUs) && r.maxLatencyUs >= 0
      && r.maxLatencyUs <= plan.maxLatencyUs, 'clock or resource failure');
    const key = JSON.stringify([r.family, r.arm, r.aIsWhite]);
    check(!slots.has(key), 'duplicate colour');
    slots.set(key, r);
  }

  const pairs = [];
  for (const { family, opening } of plan.families) {
    const pair = { family };
    for (const arm of arms) {
      let points = 0;
      for (const white of [true, false]) {
        const r = slots.get(JSON.stringify([family, arm, white]));
        check(r && r.opening === opening, 'missing or mismatched opening');
        check(Array.isArray(r.moves) && positive(r.plies) && r.moves.length === r.plies
          && r.plies <= plan.maxPlies, 'invalid length');
        let i = 0;
        const end = await playLine(opening, plan.maxPlies, () => r.moves[i++]);
        check(end.plies === r.plies && end.reason === r.reason && end.result === r.result
          && end.reason !== 'ply-limit', 'unverified or censored game');
        points += end.result === '1/2-1/2' ? 0.5 : Number(white === (end.result === '1-0'));
      }
      pair[arm] = points / 2;
    }
    pairs.push(pair);
  }
  const conventional = compare(pairs, 'conventional');
  const incumbent = compare(pairs, 'incumbent');
  const pass = scheduleVerified && conventional.lower > plan.margin && incumbent.lower > plan.margin;
  return { decision: pass ? 'review' : 'inconclusive', live: false,
    scheduleVerified, margin: plan.margin, conventional, incumbent, pairs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const read = async path => JSON.parse(await readFile(path, 'utf8'));
    const plan = await read(process.argv[2]);
    const result = process.argv[3] === '--schedule'
      ? schedule(plan) : await assess(plan, await read(process.argv[3]));
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error('Invalid experiment:', error.message);
    process.exitCode = 2;
  }
}
