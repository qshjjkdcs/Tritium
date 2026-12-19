import test from 'node:test';
import assert from 'node:assert/strict';
import { augmentWithSearch } from '../tools/search_augmented.mjs';

test('search-augmented: blends prior with search and sorts', () => {
  const cs = [{ uci: 'a', prior: 1, search: 0 }, { uci: 'b', prior: 0, search: 1 }];
  let r = augmentWithSearch(cs, { weight: 0.5 });
  assert.equal(r[0].score, 0.5);
  assert.equal(r[1].score, 0.5);
  r = augmentWithSearch(cs, { weight: 0 });
  assert.equal(r[0].uci, 'a');
  r = augmentWithSearch(cs, { weight: 1 });
  assert.equal(r[0].uci, 'b');
  assert.throws(() => augmentWithSearch(cs, { weight: 2 }));
  assert.equal(augmentWithSearch([{ uci: 'x', prior: 3 }])[0].score, 1.5);
});
