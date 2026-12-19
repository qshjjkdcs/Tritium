#!/usr/bin/env python3
"""Minimal NNUE trainer for the Tritium/Obsidian network (numpy).

Architecture (from src/nnue.h): features 13 king buckets x 2 colours x 6 piece
types x 64 squares -> feature weights [1536]; accumulator -> "clipped square"
activation of 768 pairs -> L1 int8 [1536,16] -> clipped ReLU + square (32) ->
L2 float [32,32] -> clipped ReLU (32) -> L3 [32] -> scalar * 400 (cp).

Train: logistic loss on the self-play WDL target (1 / 0.5 / 0) from
training.jsonl (fields fen, target, sampleWeight). Output: a new network file in
the same layout as net87perm.bin.

This is a float prototype: quantisation (int16 features, int8 L1) is applied
only when writing the net. It is a first trainer, not yet strength-validated.
"""
import argparse
import json
import sys

import numpy as np

KB = [0, 1, 2, 3, 3, 2, 1, 0,
      4, 5, 6, 7, 7, 6, 5, 4,
      8, 8, 9, 9, 9, 9, 8, 8,
      10, 10, 10, 10, 10, 10, 10, 10,
      11, 11, 11, 11, 11, 11, 11, 11,
      11, 11, 11, 11, 11, 11, 11, 11,
      12, 12, 12, 12, 12, 12, 12, 12,
      12, 12, 12, 12, 12, 12, 12, 12]
NAMES = ['FW', 'FB', 'L1W', 'L1B', 'L2W', 'L2B', 'L3W', 'L3B']
SHAPES = [(13, 2, 6, 64, 1536), (1536,), (8, 1536, 16), (8, 16), (8, 32, 32), (8, 32), (8, 32), (8,)]
DTYPES = [np.int16, np.int16, np.int8, np.float32, np.float32, np.float32, np.float32, np.float32]
L1MUL = 1.0 / float((255 * 255 * 128) >> 9)   # 1/16256


def read_net(path):
    data = open(path, 'rb').read()
    out = {}
    off = 0
    for name, shape, dtype in zip(NAMES, SHAPES, DTYPES):
        n = int(np.prod(shape))
        out[name] = np.frombuffer(data, dtype=dtype, count=n, offset=off).reshape(shape).copy()
        off += n * np.dtype(dtype).itemsize
    return out


def write_net(net, path):
    chunks = []
    for name, shape, dtype in zip(NAMES, SHAPES, DTYPES):
        arr = np.asarray(net[name], dtype=dtype)
        assert arr.shape == shape, (name, arr.shape)
        chunks.append(arr.tobytes())
    blob = b''.join(chunks)
    if len(blob) < 30905920:
        blob += b'\0' * (30905920 - len(blob))
    open(path, 'wb').write(blob)


PT = 'PNBRQK'


def fen_features(fen):
    parts = fen.split()
    board, stm = parts[0], (0 if parts[1] == 'w' else 1)
    pieces = []
    rank, file = 7, 0
    for ch in board:
        if ch == '/':
            rank -= 1
            file = 0
        elif ch.isdigit():
            file += int(ch)
        else:
            color = 0 if ch.isupper() else 1
            pt = PT.index(ch.upper())
            pieces.append((file + rank * 8, color, pt))
            file += 1
    idx = []
    for S in (0, 1):
        king = next(sq for sq, c, pt in pieces if c == S and pt == 5)
        b = KB[king ^ (56 if S else 0)]
        for sq, c, pt in pieces:
            q = (sq ^ 7) if (king & 4) else sq
            rel = q ^ (56 if S else 0)
            cd = 1 if c != S else 0
            idx.append((((b * 2 + cd) * 6 + pt) * 64 + rel, S))
    return idx


def bucket_of(fen):
    n = sum(1 for c in fen.split()[0] if c not in '12345678/')
    return min(7, max(0, (n - 2) // 4))


def forward(net, idx, bkt):
    """Returns out (scalar) + cache; idx is the list from fen_features."""
    W = net['FW'].reshape(-1, 1536).astype(np.float32)
    bias = net['FB'].astype(np.float32)
    ft = np.empty(1536, dtype=np.float32)
    persp = []
    for S in (0, 1):
        keys = [k for k, s in idx if s == S]
        acc = bias + W[keys].sum(0)
        a = np.clip(acc[:768], 0, 255)
        b = np.clip(acc[768:], 0, 255)
        ft[S * 768:(S + 1) * 768] = np.floor((a * b) / 512.0)
        persp.append((keys, a, b))
    l1w = net['L1W'][bkt].astype(np.float32)
    l1 = l1w.T @ ft * L1MUL + net['L1B'][bkt]
    l1c = np.clip(l1, 0, 1)
    l1o = np.concatenate([l1c, np.clip(l1 * l1, 0, 1)])
    l2 = l1o @ net['L2W'][bkt] + net['L2B'][bkt]
    l2o = np.clip(l2, 0, 1)
    out = float(net['L3W'][bkt] @ l2o + net['L3B'][bkt])
    cache = (ft, persp, l1w, l1, l1c, l1o, l2, l2o)
    return out, cache


def sample_loss(out, r, target_field):
    """Returns (loss, d loss / d out) for one row."""
    if target_field == 'searchCp':
        s = r['searchCp'] / 400.0
        return 0.5 * (out - s) ** 2, out - s
    t = r['target']
    p = 1.0 / (1.0 + np.exp(-out))
    return -(t * np.log(max(p, 1e-9)) + (1 - t) * np.log(max(1 - p, 1e-9))), p - t


def backward(net, bkt, dout, cache, grads):
    """Accumulate gradients (grads dict of arrays) for one sample."""
    ft, persp, l1w, l1, l1c, l1o, l2, l2o = cache
    grads['L3W'][bkt] += dout * l2o
    grads['L3B'][bkt] += dout
    dl2o = net['L3W'][bkt] * dout
    dl2 = dl2o * ((l2 > 0) & (l2 < 1))
    grads['L2W'][bkt] += np.outer(l1o, dl2)
    grads['L2B'][bkt] += dl2
    dl1o = net['L2W'][bkt] @ dl2
    dl1c = dl1o[:16] + dl1o[16:] * 2.0 * np.clip(l1, 0, 1)
    dl1 = dl1c * ((l1 > 0) & (l1 < 1))
    grads['L1W'][bkt] += np.outer(ft, dl1)
    grads['L1B'][bkt] += dl1
    dft = l1w @ dl1
    for S in (0, 1):
        keys, a, b = persp[S]
        d = dft[S * 768:(S + 1) * 768]
        da = d * b / 512.0
        db = d * a / 512.0
        da[a <= 0] = 0
        da[a >= 255] = 0
        db[b <= 0] = 0
        db[b >= 255] = 0
        dacc = np.concatenate([da, db]).astype(np.float32)
        grads['FB'] += dacc
        grads['FW'].append((keys, dacc))
    return dout


def eval_fen(net, fen):
    idx = fen_features(fen)
    out, _ = forward(net, idx, bucket_of(fen))
    return out * 400.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--net', default='net87perm.bin')
    ap.add_argument('--out', required=True)
    ap.add_argument('--epochs', type=int, default=1)
    ap.add_argument('--lr', type=float, default=0.002)
    ap.add_argument('--lr-feature', type=float, default=0.0002)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--val-frac', type=float, default=0.1)
    ap.add_argument('--lr-schedule', choices=['constant', 'cosine'], default='constant')
    ap.add_argument('--recipe', default=None)
    ap.add_argument('--sample-replay', action='store_true')
    ap.add_argument('--decisive-boost', type=float, default=1.0)
    ap.add_argument('--skip-draws', action='store_true')
    ap.add_argument('--freeze-features', action='store_true')
    ap.add_argument('--freeze-l1', action='store_true')
    ap.add_argument('--target-field', choices=['target', 'searchCp'], default='target')
    ap.add_argument('--batch', type=int, default=1)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)
    net = read_net(args.net)
    # float shadow copies that we train
    f = {'FW': net['FW'].astype(np.float32).reshape(-1, 1536), 'FB': net['FB'].astype(np.float32).copy(),
         'L1W': net['L1W'].astype(np.float32), 'L1B': net['L1B'].astype(np.float32).copy(),
         'L2W': net['L2W'].astype(np.float32).copy(), 'L2B': net['L2B'].astype(np.float32).copy(),
         'L3W': net['L3W'].astype(np.float32).copy(), 'L3B': net['L3B'].astype(np.float32).copy()}
    rows = [json.loads(l) for l in open(args.data, encoding='utf-8') if l.strip()]
    if args.skip_draws:
        rows = [r for r in rows if r['target'] != 0.5]
    if args.limit:
        rows = rows[:args.limit]
    print('loaded %d rows' % len(rows))
    feats = [fen_features(r['fen']) for r in rows]
    bkts = [bucket_of(r['fen']) for r in rows]
    se = [0.0, 0.0]
    for r in rows:
        se[0] += r['target']; se[1] += 1
    print('mean target %.3f' % (se[0] / se[1]))
    print('startpos cp before: %.1f' % eval_fen(f, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))
    n = len(rows)
    val_idx = []
    if args.val_frac > 0 and n >= 10:
        perm = rng.permutation(n)
        val_idx = list(perm[:max(1, int(n * args.val_frac))])
        vs = set(val_idx)
        train_idx = [i for i in range(n) if i not in vs]
    else:
        train_idx = list(range(n))

    def val_loss():
        if not val_idx:
            return float('nan')
        tot = 0.0
        for i in val_idx:
            out, _ = forward(f, feats[i], bkts[i])
            tot += sample_loss(out, rows[i], args.target_field)[0]
        return tot / len(val_idx)

    best_val = val_loss()
    best_f = None
    print('val rows %d, val loss before %.4f' % (len(val_idx), best_val))
    total_steps = args.epochs * len(train_idx)
    step = 0
    warm = 100
    minfr = 0.1
    if args.recipe:
        try:
            rp = json.load(open(args.recipe, encoding='utf-8')).get('lr', {})
            warm = int(rp.get('warmupSteps', 100))
            minfr = float(rp.get('minLrFraction', 0.1))
        except Exception:
            pass

    def sched(t):
        if args.lr_schedule == 'constant':
            return 1.0
        if warm > 0 and t < warm:
            return (t + 1) / warm
        tt = min(1.0, max(0.0, (t - warm) / max(1, total_steps - warm)))
        return minfr + 0.5 * (1 - minfr) * (1 + math.cos(math.pi * tt))

    import math
    if args.sample_replay:
        pr = np.array([float(r.get('replayProbability', 0.0)) for r in rows], dtype=np.float64)
        probs = np.zeros(len(rows))
        probs[train_idx] = pr[train_idx]
        if probs.sum() <= 0:
            probs[train_idx] = 1.0
        probs = probs / probs.sum()

    for ep in range(args.epochs):
        if args.sample_replay:
            order = rng.choice(len(rows), size=len(train_idx), p=probs)
        else:
            order = rng.permutation(train_idx)
        loss = 0.0
        bs = max(1, args.batch)
        for start in range(0, len(order), bs):
            chunk = order[start:start + bs]
            grads = {'FW': [], 'FB': np.zeros_like(f['FB']),
                     'L1W': np.zeros_like(f['L1W']), 'L1B': np.zeros_like(f['L1B']),
                     'L2W': np.zeros_like(f['L2W']), 'L2B': np.zeros_like(f['L2B']),
                     'L3W': np.zeros_like(f['L3W']), 'L3B': np.zeros_like(f['L3B'])}
            for i in chunk:
                r = rows[i]
                out, cache = forward(f, feats[i], bkts[i])
                l_i, d_i = sample_loss(out, r, args.target_field)
                loss += l_i
                w = float(r.get('sampleWeight', 1.0)) * (args.decisive_boost if r['target'] != 0.5 else 1.0)
                backward(f, bkts[i], d_i * w, cache, grads)
            sc = sched(step); step += 1
            g = sc * args.lr / len(chunk)
            f['L3W'] -= g * grads['L3W']; f['L3B'] -= g * grads['L3B']
            f['L2W'] -= g * grads['L2W']; f['L2B'] -= g * grads['L2B']
            if not args.freeze_l1:
                f['L1W'] -= g * grads['L1W']; f['L1B'] -= g * grads['L1B']
            if not args.freeze_features:
                gf = sc * args.lr_feature / len(chunk)
                for keys, dacc in grads['FW']:
                    f['FW'][keys] -= gf * dacc
                f['FB'] -= gf * grads['FB']
        vl = val_loss()
        if vl < best_val:
            best_val = vl
            best_f = {k: v.copy() for k, v in f.items()}
        print('epoch %d loss %.4f val %.4f%s' % (ep + 1, loss / len(train_idx), vl, ' *best' if best_f is not None and vl == best_val else ''))
    if best_f is not None:
        f = best_f
        print('using best-val checkpoint (val %.4f)' % best_val)
    print('startpos cp after: %.1f' % eval_fen(f, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))
    # quantise back
    out = {'FW': np.clip(np.rint(f['FW']), -32768, 32767).astype(np.int16).reshape(13, 2, 6, 64, 1536),
           'FB': np.clip(np.rint(f['FB']), -32768, 32767).astype(np.int16),
           'L1W': np.clip(np.rint(f['L1W']), -128, 127).astype(np.int8),
           'L1B': f['L1B'], 'L2W': f['L2W'], 'L2B': f['L2B'], 'L3W': f['L3W'], 'L3B': f['L3B']}
    write_net(out, args.out)
    print('wrote', args.out)


if __name__ == '__main__':
    main()
