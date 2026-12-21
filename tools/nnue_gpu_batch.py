"""Batched CUDA NNUE forward over self-play dataset fens; compare with numpy.
Usage: python tools/nnue_gpu_batch.py <dataset.jsonl> [N=256] [net89perm.bin]
"""
import json, sys, time, glob
from pathlib import Path
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt


def main():
    path = sys.argv[1]
    N = int(sys.argv[2]) if len(sys.argv) > 2 else 256
    netpath = sys.argv[3] if len(sys.argv) > 3 else 'net89perm.bin'
    rows = []
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f):
            if i >= N: break
            rows.append(json.loads(line))
    net = nt.read_net(netpath)
    feats = [nt.fen_features(r['fen']) for r in rows]
    bkts = np.array([nt.bucket_of(r['fen']) for r in rows], dtype=np.int64)
    n = len(rows)
    dev = torch.device('cuda')
    FW = torch.from_numpy(net['FW']).to(dev).float().reshape(-1, 1536)
    FB = torch.from_numpy(net['FB']).to(dev).float()

    def batch_forward():
        out = torch.empty(n, device=dev)
        accs = []
        for S in (0, 1):
            fi = []; pi = []
            for i, f in enumerate(feats):
                for k, p in f:
                    if p == S: fi.append(k); pi.append(i)
            acc = FB.expand(n, 1536).clone()
            acc.index_add_(0, torch.tensor(pi, device=dev), FW[torch.tensor(fi, device=dev)])
            a = torch.clamp(acc[:, :768], 0, 255); b = torch.clamp(acc[:, 768:], 0, 255)
            accs.append(torch.floor(a * b / 512.0))
        ft = torch.cat(accs, 1)
        out = torch.empty(n, device=dev)
        for b in range(8):
            m = (bkts == b)
            if not m.any(): continue
            t = torch.from_numpy(m).to(dev)
            l1 = ft[t] @ torch.from_numpy(net['L1W'][b]).to(dev).float() * nt.L1MUL + torch.from_numpy(net['L1B'][b]).to(dev).float()
            l1c = torch.clamp(l1, 0, 1)
            l1o = torch.cat([l1c, torch.clamp(l1 * l1, 0, 1)], 1)
            l2 = l1o @ torch.from_numpy(net['L2W'][b]).to(dev).float() + torch.from_numpy(net['L2B'][b]).to(dev).float()
            l2o = torch.clamp(l2, 0, 1)
            out[t] = l2o @ torch.from_numpy(net['L3W'][b]).to(dev).float() + torch.tensor(float(net['L3B'][b]), device=dev)
        return out

    torch.cuda.synchronize()
    out = batch_forward(); torch.cuda.synchronize()
    npout = np.array([nt.forward(net, f, int(b))[0] for f, b in zip(feats[:30], bkts[:30])])
    torchout = out[:30].cpu().numpy()
    print('N', n, 'max abs diff (first 30)', float(np.max(np.abs(npout - torchout))))
    for label, fn in (('cuda', batch_forward),):
        t0 = time.perf_counter(); fn(); torch.cuda.synchronize()
        print(label, 'batch', n, 'in', round((time.perf_counter() - t0) * 1000, 1), 'ms')
    t0 = time.perf_counter()
    for f, b in zip(feats, bkts): nt.forward(net, f, int(b))
    print('numpy', n, 'in', round((time.perf_counter() - t0) * 1000, 1), 'ms')


if __name__ == '__main__':
    main()
