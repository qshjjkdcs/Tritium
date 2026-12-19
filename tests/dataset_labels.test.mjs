import test from 'node:test';
import assert from 'node:assert/strict';
import { outcomeScore, labelRecords } from '../tools/dataset_labels.mjs';

test('dataset labels: side-to-move WDL target', () => {
  assert.equal(outcomeScore('1-0'), 1);
  assert.equal(outcomeScore('0-1'), 0);
  assert.equal(outcomeScore('1/2-1/2'), 0.5);
  assert.throws(() => outcomeScore('*'));
  const recs = [{ game: 0, side: 'w' }, { game: 0, side: 'b' }];
  const metas = [{ gameId: 0, result: '1-0' }];
  const l = labelRecords(recs, metas);
  assert.equal(l[0].target, 1);
  assert.equal(l[1].target, 0);
  assert.equal(l[0].wdl, '1-0');
  assert.throws(() => labelRecords([{ game: 1, side: 'w' }], metas));
});
