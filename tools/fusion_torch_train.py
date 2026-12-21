"""CUDA/CPU Torch trainer for Tritium NNUE (searchCp MSE, mirrors nnue_train forward).

Incremental trainer for Fusion:
- rows with split=="train" are optimised; rows with split=="val" are held out and scored
- checkpoint includes weights, completed epoch count and metric history; --resume continues it
- --device auto prefers CUDA and falls back to CPU (CPU is also used when CUDA is unavailable)
- prints human-readable epoch lines and one machine-readable `FUSION_METRICS {...}` line

Usage: python tools/fusion_torch_train.py --data labelled.jsonl [--net net89perm.bin]
       [--epochs 1] [--lr 0.001] [--out candidate.bin] [--save trainer.pt] [--resume]
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt

TARGETS = None  # legacy module-level targets used by tools/fusion_grad_check.py


def forward_batch(P, feats, bkts, targets=None):
    """Return sum of 0.5*(out-target)^2 over the batch (same units as nnue_train)."""
    if targets is None:
        targets = TARGETS
    n = len(feats)
    dev = P['FB'].device
    parts = []
    for S in (0, 1):
        fi, pi = [], []
        for i, f in enumerate(feats):
            for k, p in f:
                if p == S:
                    fi.append(k)
                    pi.append(i)
        acc = P['FB'].unsqueeze(0).expand(n, 1536).clone()
        if fi:
            acc = acc.index_add(0, torch.tensor(pi, device=dev),
                                P['FW'].reshape(-1, 1536)[torch.tensor(fi, device=dev)])
        a = torch.clamp(acc[:, :768], 0, 255)
        b = torch.clamp(acc[:, 768:], 0, 255)
        parts.append(torch.floor(a * b / 512.0))
    ft = torch.cat(parts, 1)
    loss = ft.new_zeros(())
    for b in range(8):
        m = torch.tensor(bkts == b, device=dev)
        if not bool(m.any()):
            continue
        l1 = ft[m] @ P['L1W'][b] * nt.L1MUL + P['L1B'][b]
        l1c = torch.clamp(l1, 0, 1)
        l1o = torch.cat([l1c, torch.clamp(l1 * l1, 0, 1)], 1)
        l2 = l1o @ P['L2W'][b] + P['L2B'][b]
        l2o = torch.clamp(l2, 0, 1)
        out = l2o @ P['L3W'][b] + P['L3B'][b]
        loss = loss + 0.5 * ((out - targets[m]) ** 2).sum()
    return loss


def load_rows(path, limit):
    rows = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    train = [r for r in rows if r.get('split') == 'train'] if any('split' in r for r in rows) else list(rows)
    val = [r for r in rows if r.get('split') == 'val'] if any('split' in r for r in rows) else []
    if limit:
        train = train[:limit]
    return rows, train, val


def prepare(rows, device):
    feats = [nt.fen_features(r['fen']) for r in rows]
    bkts = np.array([nt.bucket_of(r['fen']) for r in rows], dtype=np.int64)
    targets = torch.tensor([r['searchCp'] * 2.4 / 400.0 for r in rows], dtype=torch.float32, device=device)
    return feats, bkts, targets


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--net', default='net89perm.bin')
    ap.add_argument('--epochs', type=int, default=1)
    ap.add_argument('--lr', type=float, default=0.001)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--out', default='')
    ap.add_argument('--save', default='')
    ap.add_argument('--resume', action='store_true')
    ap.add_argument('--device', default='auto', choices=['auto', 'cuda', 'cpu'])
    ap.add_argument('--seed', type=int, default=20261221)
    a = ap.parse_args()

    if a.device == 'cuda' and not torch.cuda.is_available():
        print('FUSION_ERROR cuda requested but unavailable', file=sys.stderr)
        return 2
    if a.device == 'cuda' or (a.device == 'auto' and torch.cuda.is_available()):
        dev = torch.device('cuda')
        backend = 'cuda'
    else:
        dev = torch.device('cpu')
        backend = 'cpu'
    torch.manual_seed(a.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(a.seed)

    net = nt.read_net(a.net)
    all_rows, tr, val = load_rows(a.data, a.limit)
    if not tr:
        print('FUSION_ERROR no train rows', file=sys.stderr)
        return 2
    t0 = time.perf_counter()
    feats, bkts, targets = prepare(tr, dev)
    vfeats, vbkts, vtargets = prepare(val, dev) if val else ([], [], None)
    prepSec = time.perf_counter() - t0

    P = {k: nn.Parameter(torch.tensor(np.asarray(v, dtype=np.float32), device=dev)) for k, v in net.items()}
    opt = torch.optim.SGD(list(P.values()), lr=a.lr)
    startEpoch = 0
    history = []
    if a.save and a.resume and Path(a.save).exists():
        ck = torch.load(a.save, map_location=dev, weights_only=False)
        # Accept both the first plain Parameter-dict checkpoints and the new envelope.
        if isinstance(ck, dict) and ck.get('schema') == 'fusion-torch-checkpoint-v1':
            weights = ck['weights']
            startEpoch = int(ck.get('epoch', 0))
            history = list(ck.get('history', []))
        else:
            weights = ck
        for k in P:
            if k not in weights:
                raise RuntimeError('checkpoint missing ' + k)
            P[k].data.copy_(weights[k].to(dev))
        print('resumed from', a.save, 'after epoch', startEpoch)

    tTrain = time.perf_counter()
    epochsRun = 0
    for ep in range(a.epochs):
        opt.zero_grad()
        lossSum = forward_batch(P, feats, bkts, targets)
        lossSum.backward()
        opt.step()
        epochsRun += 1
        epochNo = startEpoch + epochsRun
        trainMean = float(lossSum.item()) / len(tr)
        valMean = None
        if val:
            with torch.no_grad():
                valMean = float(forward_batch(P, vfeats, vbkts, vtargets).item()) / len(val)
        entry = {'epoch': epochNo, 'trainLoss': trainMean, 'valLoss': valMean,
                 'trainRows': len(tr), 'valRows': len(val),
                 'elapsedSec': round(time.perf_counter() - tTrain, 4)}
        history.append(entry)
        print('epoch', epochNo, 'loss', f'{trainMean:.8f}',
              'val_loss', 'n/a' if valMean is None else f'{valMean:.8f}',
              't', round(time.perf_counter() - tTrain, 3), 's')
        if a.save:
            # Write via a sibling temp file so an interrupted save cannot corrupt the checkpoint.
            tmp = str(a.save) + '.tmp'
            torch.save({'schema': 'fusion-torch-checkpoint-v1', 'weights': {k: P[k].detach().cpu() for k in P},
                        'epoch': epochNo, 'history': history, 'savedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}, tmp)
            Path(tmp).replace(a.save)

    tWrite = time.perf_counter()
    if a.out:
        out = {k: P[k].detach().cpu().numpy() for k in P}
        nt.write_net(out, a.out)
        print('wrote', a.out)

    trainSec = max(1e-9, time.perf_counter() - tTrain)
    vram = None
    if backend == 'cuda':
        vram = int(torch.cuda.max_memory_allocated(dev))
    metrics = {
        'schema': 'fusion-train-metrics-v1', 'backend': backend,
        'deviceName': torch.cuda.get_device_name(0) if backend == 'cuda' else 'cpu',
        'rows': len(all_rows), 'trainRows': len(tr), 'valRows': len(val),
        'epochsRequested': a.epochs, 'epochsRun': epochsRun, 'epoch': startEpoch + epochsRun,
        'epochsStart': startEpoch, 'lr': a.lr, 'seed': a.seed,
        'trainLoss': history[-1]['trainLoss'] if history else None,
        'valLoss': history[-1]['valLoss'] if history else None,
        'losses': [h['trainLoss'] for h in history],
        'valLosses': [h['valLoss'] for h in history],
        'history': history, 'prepSec': round(prepSec, 4), 'trainSec': round(trainSec, 4),
        'rowsPerSec': round(len(tr) * epochsRun / trainSec, 2),
        'samplesPerSec': round(len(tr) * epochsRun / trainSec, 2),
        'checkpoint': a.save or None, 'candidate': a.out or None,
        'vramPeakBytes': vram,
        'torch': torch.__version__,
    }
    print('rows', len(tr), 'val_rows', len(val), 'total', round(time.perf_counter() - t0, 3), 's')
    print('FUSION_METRICS ' + json.dumps(metrics))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
