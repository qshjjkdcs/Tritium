#!/usr/bin/env python3
"""Minimal NNUE trainer for the Tritium/Obsidian network (numpy).

Architecture (from src/nnue.h): features 13 king buckets x 2 colours x 6 piece
types x 64 squares -> feature weights [1536]; accumulator -> "clipped square"
activation of 768 pairs -> L1 int8 [1536,16] -> clipped ReLU + square (32) ->
L2 float [32,32] -> clipped ReLU (32) -> L3 [32] -> scalar * 400 (raw side-to-move units).

Train: logistic loss on the self-play WDL target (1 / 0.5 / 0) from
training.jsonl (fields fen, target, sampleWeight). Output: a new network file in
the same layout as net87perm.bin.

This is a float prototype: quantisation (int16 features, int8 L1) is applied
when scoring and writing checkpoints. It is a first trainer, not yet strength-validated.
"""
import argparse
import json
from pathlib import Path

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
    data = Path(path).read_bytes()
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
        if arr.shape != shape or not np.isfinite(arr).all():
            raise ValueError(f'invalid weights in {name}')
        chunks.append(arr.tobytes())
    blob = b''.join(chunks)
    if len(blob) < 30905920:
        blob += b'\0' * (30905920 - len(blob))
    Path(path).write_bytes(blob)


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
            # The engine concatenates the moving side first.
            idx.append((((b * 2 + cd) * 6 + pt) * 64 + rel, S ^ stm))
    return idx


def bucket_of(fen):
    n = sum(1 for c in fen.split()[0] if c not in '12345678/')
    return min(7, max(0, (n - 2) // 4))


def forward(net, idx, bkt):
    """Returns out (scalar) + cache; idx is the list from fen_features."""
    W = net['FW'].reshape(-1, 1536)
    bias = net['FB'].astype(np.float32)
    ft = np.empty(1536, dtype=np.float32)
    persp = []
    for S in (0, 1):
        keys = [k for k, s in idx if s == S]
        acc = bias + W[keys].sum(0, dtype=np.float32)
        a = np.clip(acc[:768], 0, 255)
        b = np.clip(acc[768:], 0, 255)
        ft[S * 768:(S + 1) * 768] = np.floor((a * b) / 512.0)
        persp.append((keys, a, b))
    l1w = net['L1W'][bkt].astype(np.float32, copy=False)
    l1 = l1w.T @ ft * L1MUL + net['L1B'][bkt]
    l1c = np.clip(l1, 0, 1)
    l1o = np.concatenate([l1c, np.clip(l1 * l1, 0, 1)])
    l2 = l1o @ net['L2W'][bkt] + net['L2B'][bkt]
    l2o = np.clip(l2, 0, 1)
    out = float(net['L3W'][bkt] @ l2o + net['L3B'][bkt])
    cache = (ft, persp, l1w, l1, l1c, l1o, l2, l2o)
    return out, cache


def sample_loss(out, r, target_field, wdl_mix=0.0):
    """Returns (loss, d loss / d out) for one row."""
    if target_field == 'searchCp':
        # Invert UCI::normalizeToCp for Tritium, up to integer truncation.
        s = r['searchCp'] * 2.4 / 400.0
        lm, dm = 0.5 * (out - s) ** 2, out - s
        if wdl_mix > 0:
            t = r['target']
            lb, db = np.logaddexp(0, out) - t * out, sigmoid(out) - t
            return (1 - wdl_mix) * lm + wdl_mix * lb, (1 - wdl_mix) * dm + wdl_mix * db
        return lm, dm
    t = r['target']
    return np.logaddexp(0, out) - t * out, sigmoid(out) - t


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
    # Signed square remains active on (-1, 0) even when ReLU is zero.
    dl1 = dl1o[:16] * ((l1 > 0) & (l1 < 1))
    dl1 += dl1o[16:] * 2 * l1 * (np.abs(l1) < 1)
    grads['L1W'][bkt] += np.outer(ft, dl1) * L1MUL
    grads['L1B'][bkt] += dl1
    # Straight-through derivative for the feature product floor.
    dft = (l1w @ dl1) * L1MUL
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


def split_rows(rows, meta=None):
    """Use the pipeline assignments. A network sees only board and turn."""
    groups = {}
    train, val = [], []
    terminal = {'checkmate', 'material', 'repetition', 'stalemate', 'fifty-move'}
    for r in rows:
        split = r['split']
        if split not in ('train', 'val', 'test'):
            raise ValueError('unknown split')
        for field in ('gameKey', 'game'):
            if field in r and groups.setdefault((field, r[field]), split) != split:
                raise ValueError('game crosses splits')
        if split == 'test':
            continue
        if meta is not None:
            game = meta[r['game']]
            if game['reason'] not in terminal:
                continue
            white = {'1-0': 1, '0-1': 0, '1/2-1/2': 0.5}[game['result']]
            expected = white if r['fen'].split()[1] == 'w' else 1 - white
            if game['result'] != r['wdl'] or expected != r['target']:
                raise ValueError('outcome mismatch')
        if not (0 <= r['target'] <= 1 and 0 <= r.get('sampleWeight', 1) < np.inf):
            raise ValueError('invalid training example')
        (train if split == 'train' else val).append(r)
    seen = {tuple(r['fen'].split()[:2]) for r in train}
    return train, [r for r in val if tuple(r['fen'].split()[:2]) not in seen]


def sigmoid(x):
    return np.exp(-np.logaddexp(0., -x))


def head_step(delta, x, teacher, target, rate, outcome_mix, max_drift):
    """Update one bucket in raw logit space, including an intercept in x."""
    y = (1 - outcome_mix) * sigmoid(teacher) + outcome_mix * target
    delta -= rate * (sigmoid(teacher + x @ delta) - y) * x
    # Every input is in [0,1], so the L1 norm bounds logit drift.
    norm = np.abs(delta).sum()
    if norm > max_drift / 400:
        delta *= (max_drift / 400) / norm


def fit_head(net, rows, rng, args):
    # Cache only frozen activations. No full feature copies or backprop.
    delta = np.zeros((8, 33))
    cache = []
    for r in rows:
        b = bucket_of(r['fen'])
        teacher, state = forward(net, fen_features(r['fen']), b)
        cache.append((b, np.append(state[-1], 1.), teacher))
    for _ in range(args.epochs):
        for i in rng.permutation(len(rows)):
            b, x, teacher = cache[i]
            r = rows[i]
            head_step(delta[b], x, teacher, r['target'], args.lr * r.get('sampleWeight', 1),
                      args.outcome_mix, args.max_drift * 0.999)
    result = dict(net)
    for k, change in [('L3W', delta[:, :-1]), ('L3B', delta[:, -1])]:
        result[k] = (net[k] + change).astype(np.float32)
    dw = result['L3W'].astype(float) - net['L3W']
    db = result['L3B'].astype(float) - net['L3B']
    bound = 400 * (np.abs(dw).sum(axis=1) + np.abs(db)).max()
    if not bound <= args.max_drift:
        raise ValueError('stored head exceeds drift budget')
    print('stored head bound (raw, before arithmetic rounding)', bound)
    return result


def relative_drift(reference, candidate):
    """RMSE in champion standard deviations on the same validation rows."""
    a, b = np.asarray(reference, dtype=float), np.asarray(candidate, dtype=float)
    if a.ndim != 1 or a.size < 2 or b.shape != a.shape or not np.isfinite(a).all():
        raise ValueError('drift check needs paired finite champion evaluations')
    scale = a.std()
    if not np.isfinite(scale) or scale == 0:
        raise ValueError('drift check needs nonconstant champion evaluations')
    return np.sqrt(np.mean(np.square(b - a))) / scale if np.isfinite(b).all() else np.inf


def report(net, candidate, val):
    if not val:
        return
    def scores(model):
        return np.array([eval_fen(model, r['fen']) for r in val])
    a, b = scores(net), scores(candidate)
    target = np.array([r['target'] for r in val])
    for name, raw in [('champion', a), ('candidate', b)]:
        z = raw / 400
        print(name, 'val', len(val), 'BCE', np.mean(np.logaddexp(0, z) - target * z),
              'std raw', raw.std())
    corr = np.corrcoef(a, b)[0, 1] if a.std() and b.std() else None
    print('correlation', corr, 'sign agreement', np.mean(np.sign(a) == np.sign(b)),
          'absolute drift mean/p95/max', np.abs(a-b).mean(), *np.percentile(np.abs(a-b), [95, 100]))


def quantize(f):
    result = {}
    for k, shape, dtype in zip(NAMES, SHAPES, DTYPES):
        v = f[k].reshape(shape)
        if not np.isfinite(v).all():
            raise ValueError(f'non-finite parameter in {k}')
        if np.issubdtype(dtype, np.integer):
            limits = np.iinfo(dtype)
            v = np.clip(np.rint(v), limits.min, limits.max)
        result[k] = v.astype(dtype)
    return result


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
    ap.add_argument('--val-frac', type=float, help='only for unsplit game data, default 0.1')
    ap.add_argument('--lr-schedule', choices=['constant', 'cosine'], default='constant')
    ap.add_argument('--recipe', default=None)
    ap.add_argument('--sample-replay', action='store_true')
    ap.add_argument('--decisive-boost', type=float, default=1.0)
    ap.add_argument('--skip-draws', action='store_true')
    ap.add_argument('--freeze-features', action='store_true')
    ap.add_argument('--freeze-l1', action='store_true')
    ap.add_argument('--meta', help='selfplay.meta.json to exclude unfinished games')
    ap.add_argument('--anchored-head', action='store_true', help='train L3 against champion and results')
    ap.add_argument('--outcome-mix', type=float, default=0.1)
    ap.add_argument('--max-drift', type=float, default=8., help='raw NNUE units')
    ap.add_argument('--target-field', choices=['target', 'searchCp'], default='target')
    ap.add_argument('--batch', type=int, default=1)
    ap.add_argument('--wdl-mix', type=float, default=0.0,
                    help='with --target-field searchCp: fraction of WDL BCE mixed into the searchCp MSE')
    ap.add_argument('--max-val-drift', type=float,
                    help='reject quantized SGD epochs above this RMSE in champion validation standard deviations (0 to <1)')
    args = ap.parse_args()
    if args.max_val_drift is not None and (args.anchored_head or not 0 <= args.max_val_drift < 1):
        ap.error('--max-val-drift requires ordinary SGD and a finite limit in [0, 1)')
    if Path(args.out).exists() and Path(args.out).samefile(args.net):
        ap.error('refusing to overwrite the input net')
    if not (args.batch > 0 and args.epochs > 0 and 0 < args.lr < np.inf and (args.val_frac is None or 0 <= args.val_frac < 1)
            and 0 <= args.outcome_mix <= 1 and 0 < args.max_drift < np.inf):
        ap.error('invalid training parameters')
    if args.anchored_head and (args.batch != 1 or args.target_field != 'target' or args.sample_replay or args.lr_schedule != 'constant'
                               or args.recipe or args.decisive_boost != 1):
        ap.error('anchored head requires WDL, batch 1, constant LR and ordinary sampling')
    rng = np.random.default_rng(args.seed)
    net = read_net(args.net)
    with open(args.data, encoding='utf-8') as stream:
        data = [json.loads(line) for line in stream if line.strip()]
    meta = None
    if not args.meta and Path(args.data).name == 'training.jsonl' and Path(args.data).with_name('selfplay.meta.json').is_file():
        args.meta = Path(args.data).with_name('selfplay.meta.json')
    if args.meta:
        meta = {m['gameId']: m for m in json.loads(Path(args.meta).read_text(encoding='utf-8'))}
    elif args.anchored_head:
        ap.error('anchored outcome training requires --meta to exclude unfinished games')
    if any('split' in r for r in data):
        if args.val_frac is not None:
            ap.error('pipeline already assigns splits, omit --val-frac')
    else:
        fraction = 0.1 if args.val_frac is None else args.val_frac
        ids = [r.get('gameKey', r.get('game')) for r in data]
        groups = list(dict.fromkeys(ids))
        if fraction and (None in groups or len(groups) < 2):
            ap.error('validation needs game IDs and two games, or use --val-frac 0')
        rng.shuffle(groups)
        held = set(groups[:max(1, int(len(groups) * fraction))]) if fraction else set()
        for r, key in zip(data, ids):
            r['split'] = 'val' if key in held else 'train'
    train, val = split_rows(data, meta)
    if args.skip_draws:
        train = [r for r in train if r['target'] != 0.5]
    if args.limit:
        train = train[:args.limit]
    if not train:
        ap.error('no training examples')
    print('training rows', len(train), 'validation rows', len(val))
    if args.anchored_head:
        result = fit_head(net, train, rng, args)
        write_net(result, args.out)
        report(net, read_net(args.out), val)
        return
    rows = train + val
    train_idx = list(range(len(train)))
    val_idx = list(range(len(train), len(rows)))
    # float shadow copies that we train
    f = {'FW': net['FW'].astype(np.float32).reshape(-1, 1536), 'FB': net['FB'].astype(np.float32).copy(),
         'L1W': net['L1W'].astype(np.float32), 'L1B': net['L1B'].astype(np.float32).copy(),
         'L2W': net['L2W'].astype(np.float32).copy(), 'L2B': net['L2B'].astype(np.float32).copy(),
         'L3W': net['L3W'].astype(np.float32).copy(), 'L3B': net['L3B'].astype(np.float32).copy()}

    feats = [fen_features(r['fen']) for r in rows]
    bkts = [bucket_of(r['fen']) for r in rows]

    print('startpos raw before: %.1f' % eval_fen(f, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))

    def validate(model):
        scores = []
        total = 0.0
        for i in val_idx:
            out, _ = forward(model, feats[i], bkts[i])
            scores.append(out)
            total += sample_loss(out, rows[i], args.target_field, args.wdl_mix)[0]
        return (total / len(scores) if scores else float('nan')), scores

    best_val, reference = validate(net)
    if args.max_val_drift is not None:
        try:
            relative_drift(reference, reference)
        except ValueError as exc:
            ap.error(str(exc))
    best_f = None
    print('val rows %d, val loss before %.4f' % (len(val_idx), best_val))
    total_steps = args.epochs * ((len(train_idx) + args.batch - 1) // args.batch)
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
                l_i, d_i = sample_loss(out, r, args.target_field, args.wdl_mix)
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
        vl, scores = validate(quantize(f) if val_idx else f)
        eligible = True
        if args.max_val_drift is not None:
            drift = relative_drift(reference, scores)
            eligible = drift <= args.max_val_drift
            print('validation relative drift %.6f%s' % (drift, '' if eligible else ' rejected'))
        improved = eligible and vl < best_val
        if improved:
            best_val = vl
            best_f = {k: v.copy() for k, v in f.items()}
        print('epoch %d loss %.4f val %.4f%s' % (ep + 1, loss / len(train_idx), vl, ' *best' if improved else ''))
    if val_idx and best_f is None:
        print('no eligible improvement, keeping champion')
        write_net(net, args.out)
        return
    if best_f is not None:
        f = best_f
        print('using best-val checkpoint (val %.4f)' % best_val)
    print('startpos raw after: %.1f' % eval_fen(f, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))
    out = quantize(f)
    write_net(out, args.out)
    report(net, read_net(args.out), val)
    print('wrote', args.out)


if __name__ == '__main__':
    main()
