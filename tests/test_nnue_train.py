"""Run from repository root with the champion engine and net."""
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import nnue_train as t

# Self-play positions, one per output bucket and side.
FENS = """1R6/7k/8/7K/6r1/8/6P1/8 b - - 0 51
1R6/7k/8/7K/8/8/6r1/8 w - - 0 52
R7/1K4p1/7p/2B5/2P2n2/7k/2P5/8 b - - 0 45
R7/1K4p1/7p/2B5/5n2/2P4k/2P5/8 w - - 0 45
2r5/R5pk/P2B3p/4n3/2B5/2P4P/2P2K2/8 b - - 0 33
2r5/R5pk/P2B3p/8/2n5/2P4P/2P2K2/8 w - - 0 34
2r3k1/R4Bp1/2bp3p/8/5n2/B1P4P/P1P3P1/4K3 b - - 0 26
2r3k1/R4pp1/2bp3p/8/2B2n2/B1P4P/P1P3P1/4K3 w - - 0 26
2r1r1k1/R1p2pp1/2bP3p/3n4/5P2/B1PB3P/P1P2KP1/4R3 b - - 0 23
2r3k1/R1p2pp1/2bP3p/3n4/5P2/B1PB3P/P1P2KP1/4r3 w - - 0 24
2r2rk1/pRpbnppp/3p4/8/3QPP1q/2P5/P1P1B1PP/2B2RK1 b - - 0 14
2r2rk1/pRpb1ppp/2np4/8/3QPP1q/2P5/P1P1B1PP/2B2RK1 w - - 1 15
r1b1k1nr/ppp2ppp/2np4/8/3NP2q/2P5/P1P1BPPP/R1BQ1RK1 b kq - 0 8
r1b1k1nr/ppp2ppp/2np4/8/3NP2q/2b5/PPP1BPPP/R1BQ1RK1 w kq - 0 8
r1b1k1nr/pppp1ppp/2n5/8/1b1NP2q/2N5/PPP1BPPP/R1BQK2R b KQkq - 4 6
r1b1k1nr/ppp2ppp/2np4/8/1b1NP2q/2N5/PPP1BPPP/R1BQK2R w KQkq - 0 7""".splitlines()


class Trainer(unittest.TestCase):
    def test_relative_drift(self):
        ref = np.array([-2., 2.])
        self.assertAlmostEqual(t.relative_drift(ref, ref), 0)
        self.assertAlmostEqual(t.relative_drift(ref, ref * .9), .1)
        self.assertAlmostEqual(t.relative_drift(ref, ref + 1), .5)
        self.assertAlmostEqual(t.relative_drift(ref, -ref), 2)
        self.assertEqual(t.relative_drift(ref, [0, np.nan]), np.inf)
        for bad in ([], [1], [1, 1], [0, np.nan]):
            with self.assertRaises(ValueError):
                t.relative_drift(bad, bad)
        # A draw-only loss rewards a flat evaluator.
        flat = np.zeros_like(ref)
        bce = lambda z: np.mean(np.logaddexp(0, z) - .5 * z)
        self.assertLess(bce(flat), bce(ref))
        self.assertEqual(t.relative_drift(ref, flat), 1)

    def test_guard_keeps_earlier_quantized_checkpoint(self):
        import hashlib
        import json
        import tempfile

        # Fixed net and synthetic draw labels exercise selection, not playing strength.
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory) / 'fixture.jsonl'
            output = Path(directory) / 'candidate.bin'
            rows = [dict(fen=pos, target=.5, game=2*i+j, sampleWeight=1,
                         split='val' if j else 'train')
                    for i, fen in enumerate(FENS[:2])
                    for j, pos in enumerate((fen, fen.replace('1R6', '2R5')))]
            data.write_text(''.join(json.dumps(row) + '\n' for row in rows))

            def run(epochs, *options):
                subprocess.check_output([sys.executable, t.__file__, '--data', str(data),
                                         '--out', str(output), '--epochs', str(epochs),
                                         '--lr', '.04', *options])
                return hashlib.sha256(output.read_bytes()).digest()

            first = run(1)
            self.assertNotEqual(first, run(2))
            self.assertEqual(first, run(2, '--max-val-drift', '.045'))
            self.assertEqual(hashlib.sha256(Path('net87perm.bin').read_bytes()).digest(),
                             run(2, '--max-val-drift', '0'))

    def test_engine(self):
        net = t.read_net(os.getenv('NET', 'net89perm.bin'))
        engine = os.getenv('ENGINE', './Tritium.exe' if os.name == 'nt' else './Tritium')
        commands = ''.join(f'position fen {f}\neval\n' for f in FENS)
        output = subprocess.check_output([engine], input=commands + 'quit\n', text=True, timeout=30)
        values = re.findall(r'not normalized: (-?\d+)', output)
        self.assertEqual(len(values), 16)
        self.assertEqual(len({(t.bucket_of(f), f.split()[1]) for f in FENS}), 16)
        for f, score in zip(FENS, values):
            # UCI eval reports raw White score truncated to integer.
            expected = int(score) * (1 if ' w ' in f else -1)
            self.assertLess(abs(t.eval_fen(net, f) - expected), 1.001, f)

    def test_search_scale(self):
        for cp in (100, -100):
            self.assertEqual(t.sample_loss(cp * 0.006, {'searchCp': cp}, 'searchCp'), (0., 0.))

    def test_gradients(self):
        n = {k: np.zeros((1, *shape[1:]), np.float32)
             for k, shape in zip(t.NAMES[2:], t.SHAPES[2:])}
        n['FW'] = np.zeros((2, 1536), np.float32)
        n['FB'] = np.full(1536, 128, np.float32)
        n['L1B'][0, 0] = -0.4
        n['L1W'][0, 0, 0] = 3
        n['L2W'][0, 16, 0] = 1
        n['L3W'][0, 0] = 1

        def forward():
            return t.forward(n, [(0, 0), (1, 1)], 0)

        g = {k: np.zeros_like(v) for k, v in n.items()}
        g['FW'] = []
        out, cache = forward()
        t.backward(n, 0, t.sample_loss(out, {'target': 0}, 'target')[1], cache, g)
        for key, step in [('L1B', 0.001), ('L1W', 0.1), ('L2B', 0.001), ('L3W', 0.001)]:
            start = n[key].flat[0]
            n[key].flat[0] = start + step
            plus = np.logaddexp(0, forward()[0])
            n[key].flat[0] = start - step
            minus = np.logaddexp(0, forward()[0])
            n[key].flat[0] = start
            np.testing.assert_allclose(g[key].flat[0], (plus-minus)/(2*step), rtol=0.001)
        self.assertLess(g['L1B'][0, 0], 0)
        np.testing.assert_allclose(g['FW'][0][1][0], 3*t.L1MUL*g['L1B'][0, 0]/4, rtol=1e-6)

    def test_cap_and_anchor(self):
        x = np.ones(33)
        delta = np.zeros(33)
        t.head_step(delta, x, 2., 0., 1., 0., 8.)
        self.assertFalse(delta.any())
        t.head_step(delta, x, 2., 0., 1., 0.1, 8.)
        self.assertAlmostEqual(x @ delta * 400, -8.)

    def test_frozen_layers_and_saved_bound(self):
        from types import SimpleNamespace
        model = t.read_net('net87perm.bin')
        rows = [dict(fen=f, target=1.) for f in FENS]
        args = SimpleNamespace(epochs=2, lr=1., outcome_mix=0.1, max_drift=8.)
        updated = t.fit_head(model, rows, np.random.default_rng(1), args)
        for k in t.NAMES[:-2]:
            self.assertIs(model[k], updated[k])
        drift = [abs(t.eval_fen(model, f) - t.eval_fen(updated, f)) for f in FENS]
        self.assertGreater(max(drift), 0)
        self.assertLessEqual(max(drift), 8.)

    def test_split(self):
        rows = [dict(game=i, split=s, fen=FENS[i], target=0.5, wdl='1/2-1/2')
                for i, s in enumerate(['train', 'val', 'test', 'train', 'val'])]
        rows[4]['fen'] = rows[0]['fen'] + ' '
        meta = {i: dict(result='1/2-1/2', reason='ply-limit' if i == 3 else 'repetition')
                for i in range(5)}
        self.assertEqual(t.split_rows(rows, meta), ([rows[0]], [rows[1]]))
        with self.assertRaises(ValueError):
            t.split_rows(rows + [dict(rows[0], split='val')])


if __name__ == '__main__':
    unittest.main()
