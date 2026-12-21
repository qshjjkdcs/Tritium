"""First CUDA Torch trainer for Tritium NNUE (searchCp MSE, mirrors nnue_train forward).
Usage: python tools/fusion_torch_train.py --data labeled.jsonl [--net net89perm.bin] [--epochs 1] [--lr 0.001]
"""
import argparse, sys, time
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt


def forward_batch(P, feats, bkts):
    n = len(feats)
    dev = P['FB'].device
    parts = []
    for S in (0, 1):
        fi, pi = [], []
        for i, f in enumerate(feats):
            for k, p in f:
                if p == S:
                    fi.append(k); pi.append(i)
        acc = P['FB'].unsqueeze(0).expand(n, 1536).clone()
        acc = acc.index_add(0, torch.tensor(pi, device=dev), P['FW'].reshape(-1, 1536)[torch.tensor(fi, device=dev)])
        a = torch.clamp(acc[:, :768], 0, 255); b = torch.clamp(acc[:, 768:], 0, 255)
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
        loss = loss + 0.5 * ((out - TARGETS[m]) ** 2).sum()
    return loss


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True); ap.add_argument('--net', default='net89perm.bin')
    ap.add_argument('--epochs', type=int, default=1); ap.add_argument('--lr', type=float, default=0.001)
    ap.add_argument('--limit', type=int, default=0); ap.add_argument('--out', default='')
    ap.add_argument('--save', default=''); ap.add_argument('--resume', action='store_true')
    a = ap.parse_args()
    net = nt.read_net(a.net)
    rows = [__import__('json').loads(l) for l in open(a.data, encoding='utf-8') if l.strip()]
    if a.limit: rows = rows[:a.limit]
    feats = [nt.fen_features(r['fen']) for r in rows]
    bkts = np.array([nt.bucket_of(r['fen']) for r in rows], dtype=np.int64)
    global TARGETS
    dev = torch.device('cuda')
    TARGETS = torch.tensor([r['searchCp'] * 2.4 / 400.0 for r in rows], dtype=torch.float32, device=dev)
    P = {k: nn.Parameter(torch.tensor(np.asarray(v, dtype=np.float32), device=dev)) for k, v in net.items()}
    opt = torch.optim.SGD(list(P.values()), lr=a.lr)
    if a.save and a.resume and Path(a.save).exists():
        ck = torch.load(a.save, map_location=dev, weights_only=False)
        for k in P:
            P[k].data.copy_(ck[k].to(dev))
        print('resumed from', a.save)
    t0 = time.perf_counter()
    for ep in range(a.epochs):
        opt.zero_grad()
        loss = forward_batch(P, feats, bkts)
        loss.backward(); opt.step()
        print('epoch', ep + 1, 'loss', float(loss.item()), 't', round(time.perf_counter() - t0, 3), 's')
        if a.save:
            torch.save({k: P[k].detach().cpu() for k in P}, a.save)
    if a.out:
        out = {k: P[k].detach().cpu().numpy() for k in P}
        nt.write_net(out, a.out)
        print('wrote', a.out)
    print('rows', len(rows), 'total', round(time.perf_counter() - t0, 3), 's')


if __name__ == '__main__':
    main()
