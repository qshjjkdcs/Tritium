import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Chess } from '../tools/node_modules/chess.js/dist/esm/chess.js';
import { search } from '../tools/fusion_label_search.mjs';

const start = new Chess().fen();
const cp = 'info depth 1 multipv 1 score cp 41 nodes 20 pv e2e4';
const end = 'bestmove e2e4';
function simulate(...lines) {
  return search({
    newGame: async () => {},
    send: () => {},
    waitFor: async predicate => lines.find(predicate)
  }, new Chess(start), start, 2, 1000);
}

test('use the final exact score only, and skip mates', async () => {
  const exact = 'info depth 2 multipv 1 score cp -10 nodes 60 pv e2e4';
  assert.equal(await simulate(cp, exact, end), -10);
  assert.equal(await simulate(cp, 'info depth 2 multipv 1 score mate 1 pv e2e4', end), null);
  await assert.rejects(simulate(cp, end), /requested depth/);
  await assert.rejects(simulate(cp, exact + ' lowerbound', end), /requested depth/);
  await assert.rejects(simulate('info string invalid fen', exact, end), /invalid fen/);
  await assert.rejects(simulate(cp, exact, 'bestmove e2e5'), /illegal bestmove/);
});

const exe = resolve(process.env.TRITIUM_TEST_ENGINE ?? 'Tritium.exe');
const net = resolve('net89perm.bin');
const live = existsSync(exe) && existsSync(net);

test('resumption requires the same teacher, depth and rows', { skip: !live }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-label-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const teacher = join(dir, 'Tritium.exe');
  copyFileSync(exe, teacher);
  writeFileSync(join(dir, 'tritium-settings.txt'), 'multipv=3\nhumanlike=true\nelo=1000\n');
  const input = join(dir, 'rows.jsonl');
  const out = join(dir, 'labels.jsonl');
  const run = (depth = 2, weights = net) => spawnSync(process.execPath, [
    'tools/fusion_label_search.mjs', '--engine', teacher, '--dataset', input,
    '--out', out, '--eval-file', weights, '--depth', String(depth)
  ], { env: { ...process.env, TRITIUM_FUSION_WORKER: '0' }, encoding: 'utf8', timeout: 20000 });
  const row = { fen: start, side: 'w', ply: 0, key: 'test' };
  writeFileSync(input, JSON.stringify(row) + '\n');
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const saved = readFileSync(out, 'utf8');
  assert.equal(JSON.parse(saved).labelDepth, 2);
  assert.match(run().stdout, /already 1/);
  assert.equal(run(3).status, 1);
  const bad = join(dir, 'bad.bin');
  writeFileSync(bad, 'bad weights');
  assert.equal(run(2, bad).status, 1);
  assert.equal(readFileSync(out, 'utf8'), saved);
  writeFileSync(input, JSON.stringify({ ...row, fen: 'invalid' }) + '\n');
  assert.equal(run().status, 1);
  assert.equal(readFileSync(out, 'utf8'), saved);
  writeFileSync(out, '');
  assert.equal(run().status, 1);
  assert.equal(readFileSync(out, 'utf8'), '');
  assert.match(run(2, bad).stderr, /did not confirm/);
  writeFileSync(input, JSON.stringify({ ...row, side: 'b' }) + '\n');
  assert.match(run().stderr, /side mismatch/);
  // The engine rejects a position where the side to move attacks the other king.
  const illegal = { ...row, fen: '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1' };
  writeFileSync(input, JSON.stringify(illegal) + '\n');
  assert.match(run().stderr, /invalid fen/);
  assert.equal(readFileSync(out, 'utf8'), '');
  writeFileSync(input, JSON.stringify(row) + '\n');
  writeFileSync(out, saved.trimEnd());
  assert.match(run().stderr, /truncated/);
});

test('cycle ignores interrupted output and rejects malformed positions before merge', { skip: !live }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'tritium-label-cycle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'dataset.jsonl');
  const previous = join(dir, 'new-run-labelled.jsonl');
  const store = join(dir, 'labelled.jsonl');
  const run = () => spawnSync(process.execPath, [
    'tools/fusion_cycle.mjs', '--run', dir, '--engine', exe, '--net', net, '--depth', '2', '--outdir', dir
  ], { encoding: 'utf8', timeout: 20000 });
  writeFileSync(join(dir, 'selfplay.meta.json'), JSON.stringify({ result: '1-0' }));
  writeFileSync(previous, JSON.stringify({ fen: 'old batch', searchCp: 43 }) + '\n');
  writeFileSync(input, JSON.stringify({ fen: start, side: 'w', split: 'val' }) + '\n');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const saved = readFileSync(store, 'utf8');
  const row = JSON.parse(saved);
  assert.equal(row.fen, start);
  assert.equal(row.target, 1);
  assert.match(row.labelNetSha256, /^[a-f0-9]{64}$/);
  writeFileSync(input, JSON.stringify({ fen: 'invalid', split: 'train' }) + '\n');
  assert.equal(run().status, 1);
  assert.equal(readFileSync(store, 'utf8'), saved);
});
