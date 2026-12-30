import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Chess } from 'chess.js';
import { parseEngineVersion } from './analysis.mjs';

// Single serialized request per engine. Only trusted local executable paths.
export async function connect(path, timeout = 15000) {
  const executable = resolve(path);
  const child = spawn(executable, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let pending, failure;
  function fail(error) {
    failure = error;
    pending?.reject(error);
    child.kill();
  }
  child.once('error', fail);
  child.stdin.on('error', fail);
  child.once('close', () => fail(new Error('Tritium exited during analysis')));
  lines.on('line', line => {
    if (!pending) return;
    if (pending.output.length >= 10000 || line.length > 32768) return fail(new Error('Excess UCI output'));
    pending.output.push(line.trim());
    if (line.trim().split(/\s+/)[0] === pending.end) pending.resolve(pending.output);
  });
  async function request(commands, end) {
    if (failure) throw failure;
    if (pending) throw new Error('Concurrent UCI request');
    const timer = setTimeout(() => fail(new Error('Tritium timeout')), timeout);
    try {
      return await new Promise((resolve, reject) => {
        pending = { end, output: [], resolve, reject };
        child.stdin.write(commands.join('\n') + '\n');
      });
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  }
  try {
    const hello = await request(['uci'], 'uciok');
    const name = hello.find(l => /^id name Tritium\b/.test(l))?.slice(8);
    const limit = Number(hello.find(l => l.startsWith('option name MultiPV '))?.match(/max (\d+)/)?.[1]);
    if (!name || !(limit >= 2)) throw new Error('Tritium with MultiPV required');
    await request(['isready'], 'readyok');
    const binarySha256 = createHash('sha256').update(readFileSync(executable)).digest('hex');
    return {
      name,
      version: parseEngineVersion(name),
      multiPvLimit: limit,
      binarySha256,
      async search(position, count, depth) {
        if (count > limit) throw new Error('Insufficient MultiPV capacity');
        await request(['ucinewgame', 'setoption name MultiPV value ' + count, 'isready'], 'readyok');
        return request(['position ' + position, 'go depth ' + depth], 'bestmove');
      },
      close() {
        child.stdin.end('quit\n');
        setTimeout(() => child.kill(), 1000).unref();
      }
    };
  } catch (error) {
    child.kill();
    throw error;
  }
}

// Scores share the root mover's perspective. Ignore bounds and incomplete iterations.
export function compare(lines, fen, played, depth, requireBest = false) {
  const results = new Map();
  for (const line of lines) {
    const row = /^info depth (\d+) multipv (\d+) score (cp|mate) (-?\d+) .* pv (.+)$/.exec(line);
    if (!row || +row[1] !== depth || /\b(upperbound|lowerbound)\b/.test(line)) continue;
    const pv = row[5].trim().split(/\s+/);
    if (+row[2] !== 1 && pv[0] !== played) continue;
    const board = new Chess(fen);
    const san = [];
    for (const move of pv) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error('Malformed variation');
      const step = board.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
      if (step.lan !== move) throw new Error('Illegal variation');
      san.push(step.san);
    }
    const value = +row[4];
    const matePlies = 2 * Math.abs(value) - (value > 0 ? 1 : 0);
    const endsInMate = row[3] === 'mate' && pv.length === matePlies && board.isCheckmate();
    results.set(+row[2], { move: pv[0], san, unit: row[3], value, endsInMate });
  }
  const best = results.get(1);
  const actual = [...results.values()].find(r => r.move === played);
  if (!best || !actual) return null;
  if (requireBest && lines.at(-1)?.match(/^bestmove (\S+)/)?.[1] !== best.move) return null;
  const loss = best.unit === 'cp' && actual.unit === 'cp' ? best.value - actual.value : null;
  return { best, actual, loss };
}
