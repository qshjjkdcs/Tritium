"""Tiny CUDA-vs-numpy NNUE forward check (Fusion GPU trainer prerequisite).
Usage: python tools/nnue_gpu_check.py [net89perm.bin]
"""
import sys, time
from pathlib import Path
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt


def main():
    netpath = sys.argv[1] if len(sys.argv) > 1 else 'net89perm.bin'
    net = nt.read_net(netpath)
    fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    idx = nt.fen_features(fen)
    bkt = nt.bucket_of(fen)
    out_np, _ = nt.forward(net, idx, bkt)

    dev = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    FW = torch.from_numpy(net['FW']).to(dev).float().reshape(-1, 1536)
    FB = torch.from_numpy(net['FB']).to(dev).float()
    L1W = torch.from_numpy(net['L1W']).to(dev).float()
    L1B = torch.from_numpy(net['L1B']).to(dev).float()
    L2W = torch.from_numpy(net['L2W']).to(dev).float()
    L2B = torch.from_numpy(net['L2B']).to(dev).float()
    L3W = torch.from_numpy(net['L3W']).to(dev).float()
    L3B = torch.from_numpy(net['L3B']).to(dev).float()

    ft = torch.empty(1536, device=dev)
    for S in (0, 1):
        keys = [k for k, s in idx if s == S]
        acc = FB + FW[keys].sum(0)
        a = torch.clamp(acc[:768], 0, 255)
        b = torch.clamp(acc[768:], 0, 255)
        ft[S*768:(S+1)*768] = torch.floor(a * b / 512.0)
    l1 = L1W[bkt].T @ ft * nt.L1MUL + L1B[bkt]
    l1c = torch.clamp(l1, 0, 1)
    l1o = torch.cat([l1c, torch.clamp(l1*l1, 0, 1)])
    l2 = l1o @ L2W[bkt] + L2B[bkt]
    out_t = (L3W[bkt] @ torch.clamp(l2, 0, 1) + L3B[bkt]).item()
    print('device', dev, 'numpy', out_np, 'torch', out_t, 'diff', abs(out_np - out_t))

    for i in range(2):
        t0 = time.perf_counter()
        for _ in range(50):
            for S in (0, 1):
                keys = [k for k, s in idx if s == S]
                acc = FB + FW[keys].sum(0)
                a = torch.clamp(acc[:768], 0, 255); b = torch.clamp(acc[768:], 0, 255)
                ft[S*768:(S+1)*768] = torch.floor(a * b / 512.0)
            l1 = L1W[bkt].T @ ft * nt.L1MUL + L1B[bkt]
            l1c = torch.clamp(l1, 0, 1); l1o = torch.cat([l1c, torch.clamp(l1*l1, 0, 1)])
            l2 = l1o @ L2W[bkt] + L2B[bkt]
            _ = (L3W[bkt] @ torch.clamp(l2, 0, 1) + L3B[bkt]).item()
        if dev.type == 'cuda':
            torch.cuda.synchronize()
        print('torch pass', i, round((time.perf_counter() - t0) * 1000, 1), 'ms for 50 forwards')


if __name__ == '__main__':
    main()
