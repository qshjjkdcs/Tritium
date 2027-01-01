import { Chess } from 'chess.js';
import { createHash } from 'node:crypto';
import { compare } from './engine.mjs';
import { topics, estimate } from './model.mjs';
import { ANALYSIS_REQUEST_SCHEMA, ANALYSIS_RESULT_SCHEMA, createAnalysisRequest, engineIdentity } from './analysis.mjs';
import { searchWithAnalysisCache } from './analysis-cache.mjs';

export function replay(pgn) {
  if (!/(?:^|\s)(?:1-0|0-1|1\/2-1\/2)\s*$/.test(pgn) || pgn.length > 500000)
    throw new Error('Supply one completed standard PGN with a final result');
  const result = pgn.trim().split(/\s+/).at(-1);
  const headersResult = [...pgn.matchAll(/^[ \t]*\[Result\s+"([^"]+)"\]/gm)];
  if (headersResult.length > 1 || (headersResult.length && headersResult[0][1] !== result))
    throw new Error('Header contradicts game result');
  const board = new Chess();
  board.loadPgn(pgn, { strict: true });
  const headers = board.getHeaders();
  const moves = board.history({ verbose: true });
  if (!moves.length || moves.length > 600 || headers.FEN || headers.SetUp === '1'
      || (headers.Variant && headers.Variant !== 'Standard') || headers.Result !== result)
    throw new Error('Expected one standard game from the initial position');
  const check = new Chess();
  for (const move of moves) {
    if (check.isGameOver()) throw new Error('Continuation past a terminal position');
    check.move(move.san);
  }
  if (check.isGameOver()) {
    const expected = check.isCheckmate() ? (check.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
    if (expected !== result) throw new Error('Result contradicts final position');
  }
  return moves;
}

export function gameDigest(moves, side) {
  const lan = moves.map(m => m.lan);
  return createHash('sha256').update(side + ' ' + lan.join(' ')).digest('hex');
}

function phase(board, ply) {
  if (board.board().flat().filter(Boolean).length <= 12) return 'endgame';
  return ply < 20 ? 'opening' : 'middlegame';
}

// A legal mating PV demonstrates one continuation, not all defences.
// Keep such studies out of the estimated rate of missed mates in one.
export function matingStudy(shallow, deep) {
  if (!shallow || !deep || shallow.best.move !== deep.best.move) return null;
  for (const key of ['best', 'actual']) {
    const a = shallow[key], b = deep[key];
    if (a.unit !== b.unit || (a.unit === 'mate' && (!a.endsInMate || !b.endsInMate || a.value !== b.value)))
      return null;
  }
  const { best, actual } = deep;
  if (best.unit === 'mate' && best.value > 0) {
    if (actual.unit === 'mate' && actual.value > 0) return { kind: 'success' };
    return { kind: 'mate-study', mateIn: best.value, line: best.san,
      reason: 'The engine found a mating line in ' + best.value + '. Explore the replies.' };
  }
  if (best.unit === 'cp' && actual.unit === 'mate' && actual.value < 0)
    return { kind: 'mate-study', mateAgainst: -actual.value, line: best.san,
      playedLine: actual.san, reason: 'The engine found a mating reply sequence after your move.' };
  return null;
}

function decision(move, ply, before, after, options, shallow, deep) {
  const info = { ply: ply + 1, played: move.san, fen: move.before, topic: phase(before, ply) };
  const mate = options.find(m => m.san.endsWith('#'));
  if (mate) return { ...info, topic: 'finish', kind: move.san.endsWith('#') ? 'success' : 'missed-mate',
    line: [mate.san], reason: 'Checkmate in one is legal here.' };

  const reply = after.moves().find(san => san.endsWith('#'));
  if (reply) {
    // Prefer the teacher's line. The fallback proves only one-ply safety.
    const safe = m => !new Chess(m.after).moves().some(san => san.endsWith('#'));
    const teacher = options.find(m => m.lan === deep?.best.move);
    const escape = teacher && safe(teacher) ? teacher : options.find(safe);
    if (escape) return { ...info, topic: 'defend', kind: 'allows-mate', line: [escape.san],
      reason: move.san + ' allows ' + reply + '. The alternative avoids immediate mate.' };
    return { ...info, kind: 'forced' };
  }

  const study = matingStudy(shallow, deep);
  if (study) return { ...info, ...study };
  if (!deep || !shallow || deep.loss === null || shallow.loss === null
      || deep.loss < 0 || shallow.loss < 0) return { ...info, kind: 'uncertain' };
  const scores = { cpLoss: deep.loss, earlierCpLoss: shallow.loss };
  if (deep.loss < 50 && shallow.loss < 50)
    return { ...info, ...scores, kind: 'success' };
  if (deep.best.move !== shallow.best.move || Math.min(shallow.loss, deep.loss) < 100)
    return { ...info, ...scores, kind: 'uncertain' };
  if (Math.abs(deep.loss - shallow.loss) > 150)
    return { ...info, ...scores, kind: 'uncertain', unstable: true };
  return { ...info, ...scores, kind: 'review', line: deep.best.san, playedLine: deep.actual.san,
    reason: 'Both depths prefer the same alternative by at least one pawn in engine score.' };
}

export function summarize(records, history, full) {
  // Defence measures whether this game contained an avoidable mate in one.
  const evidence = records.some(r => r.kind !== 'forced') ? { defend: 0 } : {};
  const candidates = records.filter(r => r.kind === 'mate-study').map(r => ({
    ...r, prior: estimate(history, r.topic), priority: 450
  }));
  for (const topic of topics) {
    const assessed = records.filter(r => r.topic === topic && r.kind !== 'mate-study' && (r.kind === 'success' || r.line));
    if (!assessed.length) continue;
    const flags = assessed.filter(r => r.kind !== 'success');
    evidence[topic] = flags.length / assessed.length;
    const prior = estimate(history, topic);
    for (const r of flags) {
      const weight = r.cpLoss === undefined ? 500 : Math.min(400, Math.min(r.cpLoss, r.earlierCpLoss));
      candidates.push({ ...r, prior, priority: weight * (1 + (prior.repeated ? prior.risk : 0)) });
    }
  }
  candidates.sort((a,b) => b.priority - a.priority || a.ply - b.ply);
  const lessons = candidates.slice(0, full ? undefined : 3).map(r => {
    const hint = r.topic === 'defend' ? 'What check does the opponent threaten?'
      : r.topic === 'finish' ? 'Which checks leave no escape?' : 'Compare forcing moves and the replies they allow.';
    const length = full || r.kind === 'mate-study' ? undefined : r.prior.hint === 'guided' ? 4 : 2;
    return { ...r, line: r.line.slice(0, length), playedLine: r.playedLine?.slice(0, length),
      exercise: r.prior.hint === 'independent' && !full ? 'Choose a move before checking the line.' : hint };
  });
  const counts = {};
  for (const r of records) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  return { evidence, counts, lessons };
}

export async function analyze(engine, moves, side, depth, profile, full = false,
  { cacheRoot = null, includeRecords = false } = {}) {
  if (!['w','b'].includes(side) || !Number.isInteger(depth) || depth < 4 || depth > 10)
    throw new Error('Expected side w/b and depth 4 to 10');
  const lan = moves.map(m => m.lan);
  const id = gameDigest(moves, side);
  const history = profile.games.filter(g => g.id !== id);
  const records = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.color !== side) continue;
    const before = new Chess(m.before);
    const options = before.moves({ verbose: true });
    if (options.length === 1) {
      records.push({ ply: i + 1, played: m.san, kind: 'forced' });
      continue;
    }
    const position = i ? 'startpos moves ' + lan.slice(0, i).join(' ') : 'startpos';
    const inspect = async d => {
      const request = createAnalysisRequest({ position, depth: d, multipv: options.length });
      const lines = cacheRoot
        ? (await searchWithAnalysisCache(engine, request, { root: cacheRoot })).uciLines
        : await engine.search(request.position, request.multipv, request.depth);
      const get = n => compare(lines, m.before, m.lan, n, n === d);
      return { ...decision(m, i, before, new Chess(m.after), options, get(d - 1), get(d)), depth: d };
    };
    let finding = await inspect(depth);
    if (finding.unstable && depth < 10) finding = await inspect(Math.min(10, depth + 2));
    if (finding.kind === 'review') {
      // Match the actual continuation without implying the player's intent.
      let n = 1;
      while (n < finding.playedLine.length && moves[i+n]?.san === finding.playedLine[n]) n++;
      if (n > 1) finding.observed = finding.playedLine.slice(0, n);
    }
    records.push(finding);
  }
  const { evidence, counts, lessons } = summarize(records, history, full);
  const identity = typeof engine.name === 'string' && engine.name.trim()
    ? engineIdentity(engine) : { version: null };
  const report = { schema: 1, engine: engine.name, engineVersion: identity.version, engineIdentity: identity,
    analysisRequest: ANALYSIS_REQUEST_SCHEMA, analysisResult: ANALYSIS_RESULT_SCHEMA,
    depth, side, plies: moves.length,
    decisions: records.length, counts, lessons };
  const success = records.find(r => r.kind === 'success' && r.topic === 'finish')
    ?? records.find(r => r.kind === 'success' && r.cpLoss === 0 && r.earlierCpLoss === 0);
  if (success) report.reinforce = { ply: success.ply, played: success.played,
    reason: success.reason ?? 'Your move tied the top score at both depths.' };
  if (full || includeRecords) report.records = records;
  return { report, game: { id, evidence } };
}
