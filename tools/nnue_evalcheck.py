#!/usr/bin/env python3
"""Compare two NNUE nets' evaluations on a dataset (eval-preservation check).

Usage: python tools/nnue_evalcheck.py --data training.jsonl --a net87perm.bin --b cand.bin [--limit N]

Reports: mean/std cp for each net, Pearson correlation of outputs, mean |diff|
(cp), sign agreement (same winner), and WDL logistic loss on the rows' target.
Lower loss but collapsed correlation / many sign flips => strength damage.
"""
import argparse
import json

import numpy as np

import nnue_train as T


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--a', default='net87perm.bin')
    ap.add_argument('--b', required=True)
    ap.add_argument('--limit', type=int, default=0)
    args = ap.parse_args()
    A, B = T.read_net(args.a), T.read_net(args.b)
    rows = [json.loads(l) for l in open(args.data, encoding='utf-8') if l.strip()]
    if args.limit:
        step = max(1, len(rows) // args.limit)
        rows = rows[::step][:args.limit]
    n = len(rows)
    oa = np.zeros(n); ob = np.zeros(n); tg = np.zeros(n)
    for i, r in enumerate(rows):
        feats = T.fen_features(r['fen']); bkt = T.bucket_of(r['fen'])
        oa[i], _ = T.forward(A, feats, bkt)
        ob[i], _ = T.forward(B, feats, bkt)
        tg[i] = r['target']
    cpa, cpb = oa * 400, ob * 400
    corr = float(np.corrcoef(cpa, cpb)[0, 1]) if cpa.std() > 0 and cpb.std() > 0 else float('nan')
    sign_agree = float(np.mean(np.sign(cpa) == np.sign(cpb)))
    mad = float(np.mean(np.abs(cpa - cpb)))

    def ll(x):
        p = 1 / (1 + np.exp(-x))
        return float(np.mean(-(tg * np.log(np.clip(p, 1e-9, 1)) + (1 - tg) * np.log(np.clip(1 - p, 1e-9, 1)))))

    print(json.dumps({'n': n, 'pearson': round(corr, 4), 'sign_agree': round(sign_agree, 4),
                      'mean_abs_diff_cp': round(mad, 1), 'mean_cp_a': round(float(cpa.mean()), 1),
                      'mean_cp_b': round(float(cpb.mean()), 1), 'std_cp_a': round(float(cpa.std()), 1),
                      'std_cp_b': round(float(cpb.std()), 1), 'loss_a': round(ll(oa), 4), 'loss_b': round(ll(ob), 4)}))


if __name__ == '__main__':
    main()
