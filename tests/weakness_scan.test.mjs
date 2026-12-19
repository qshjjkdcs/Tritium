import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('weakness_scan flags the Qxe5 capture loss and respects WEAKNESS_MIN_LOSS', () => {
  const cmd = process.platform === 'win32' ? './weakness_scan.exe' : './weakness_scan';
  // 1.e4 e5 2.Bc4 Nc6 3.Qh5 g6?? 4.Qxe5+ — white's Qxe5 loses the queen for a pawn.
  const input = 'test t1 w e2e4 e7e5 f1c4 b8c6 d1h5 g7g6 h5e5\n';
  const r = spawnSync(cmd, [], { input, encoding: 'utf8', timeout: 10000 });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.testGames, 1);
  assert.equal(j.observerMoves, 4);
  assert.equal(j.flagged, 1);
  assert.equal(j.seeLossHistogram['1110'], 1);
  assert.match(j.examples[0], /h5e5 seeLossCp=1110/);

  const hi = spawnSync(cmd, [], {
    input, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, WEAKNESS_MIN_LOSS: '1200' },
  });
  assert.equal(JSON.parse(hi.stdout).flagged, 0);
});
