"""CUDA/CPU Torch trainer for Tritium NNUE (Fusion v2).

LLM-style training integration (all measured, no strength claims):
- curriculum-weighted + prioritized-replay weighted searchCp objective
  (sampleWeight is computed in fusion_cycle.mjs using curriculum_weights.mjs
  and replay_priorities.mjs from previous per-sample errors)
- auxiliary WDL objective from self-play outcomes (target field)
- adaptive task loss weights and warmup+cosine LR supplied by fusion_cycle.mjs
- precomputed sparse-feature indices (avoid rebuilding Python index lists /
  CUDA index tensors each epoch), optional bfloat16 autocast (--amp bf16)

The legacy unweighted forward_batch remains for tools/fusion_grad_check.py.
Checkpoint: fusion-torch-checkpoint-v1 (weights, epoch count, history).
Usage:
  python tools/fusion_torch_train.py --data labelled.jsonl --net net89perm.bin
    --epochs 1 --lr 0.001 [--out candidate.bin] [--save trainer.pt] [--resume]
    [--wdl-weight 0.1] [--eval-weight 1] [--amp off|bf16] [--errors-out errors.json]
"""
import argparse
import contextlib
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt

TARGETS = None  # legacy module-level targets used by tools/fusion_grad_check.py


def forward_batch(P, feats, bkts, targets=None):
    """Legacy unweighted sum-of-squared-error forward used by gradient checks."""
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
                    fi.append(k); pi.append(i)
        acc = P['FB'].unsqueeze(0).expand(n, 1536).clone()
        if fi:
            acc = acc.index_add(0, torch.tensor(pi, device=dev),
                                P['FW'].reshape(-1, 1536)[torch.tensor(fi, device=dev)])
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
        loss = loss + 0.5 * ((out - targets[m]) ** 2).sum()
    return loss


def load_rows(path, limit):
    rows = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    has_split = any('split' in r for r in rows)
    train = [r for r in rows if r.get('split') == 'train'] if has_split else list(rows)
    val = [r for r in rows if r.get('split') == 'val'] if has_split else []
    if limit:
        train = train[:limit]
    return rows, train, val


def fen_key(fen):
    return ' '.join(str(fen).split()[:4])


def encode_batch(rows, device, weighted=False):
    """Precompute sparse indices, bucket masks, targets, weights and WDL masks once."""
    feats = [nt.fen_features(r['fen']) for r in rows]
    bkts = np.array([nt.bucket_of(r['fen']) for r in rows], dtype=np.int64)
    idx, row_idx = [], []
    for S in (0, 1):
        fi, pi = [], []
        for i, f in enumerate(feats):
            for k, p in f:
                if p == S:
                    fi.append(k); pi.append(i)
        idx.append(torch.tensor(fi, dtype=torch.long, device=device))
        row_idx.append(torch.tensor(pi, dtype=torch.long, device=device))
    bucket_masks = [torch.tensor(bkts == b, dtype=torch.bool, device=device) for b in range(8)]
    bucket_rows = [torch.nonzero(m, as_tuple=False).squeeze(1) for m in bucket_masks]
    targets = torch.tensor([r['searchCp'] * 2.4 / 400.0 for r in rows], dtype=torch.float32, device=device)
    weights = torch.tensor([max(0.0, float(r.get('sampleWeight', 1.0))) if weighted else 1.0 for r in rows],
                           dtype=torch.float32, device=device)
    if float(weights.sum()) <= 0:
        weights = torch.ones_like(weights)
    wdl_valid = torch.tensor([('target' in r and r['target'] is not None and np.isfinite(float(r['target']))) for r in rows],
                             dtype=torch.bool, device=device)
    wdl_targets = torch.tensor([max(0.0, min(1.0, float(r.get('target', 0.0)))) for r in rows],
                               dtype=torch.float32, device=device)
    return {'n': len(rows), 'idx': idx, 'rows': row_idx, 'bucket_rows': bucket_rows, 'targets': targets,
            'weights': weights, 'wdl_valid': wdl_valid, 'wdl_rows': wdl_valid.nonzero().flatten(), 'wdl_targets': wdl_targets,
            'featureCount': sum(len(f) for f in feats)}


def forward_prepared(P, B, device):
    """Forward pass over a precomputed batch; returns raw side-to-move outputs."""
    n = B['n']
    parts = []
    for S in (0, 1):
        acc = P['FB'].unsqueeze(0).expand(n, 1536).clone()
        if B['idx'][S].numel():
            acc = acc.index_add(0, B['rows'][S], P['FW'].reshape(-1, 1536)[B['idx'][S]])
        a = torch.clamp(acc[:, :768], 0, 255); b = torch.clamp(acc[:, 768:], 0, 255)
        parts.append(torch.floor(a * b / 512.0))
    ft = torch.cat(parts, 1)
    out = torch.zeros(n, dtype=torch.float32, device=device)
    for b in range(8):
        rows_idx = B['bucket_rows'][b]
        if rows_idx.numel() == 0:
            continue
        l1 = ft[rows_idx] @ P['L1W'][b] * nt.L1MUL + P['L1B'][b]
        l1c = torch.clamp(l1, 0, 1)
        l1o = torch.cat([l1c, torch.clamp(l1 * l1, 0, 1)], 1)
        l2 = l1o @ P['L2W'][b] + P['L2B'][b]
        l2o = torch.clamp(l2, 0, 1)
        out_b = l2o @ P['L3W'][b] + P['L3B'][b]
        out = out.index_copy(0, rows_idx, out_b.to(torch.float32))
    return out


def loss_terms(out, B, eval_weight=1.0, wdl_weight=0.0):
    """Return (optimisation_sum_loss, mean_mse, mean_wdl_or_none).

    Optimisation uses the weighted SUM (same gradient scale as the legacy
    trainer when weights are uniform); reported losses are per-row means.
    """
    w = B['weights']
    wsum = w.sum()
    eval_sum = (w * 0.5 * (out - B['targets']) ** 2).sum()
    mse = eval_sum / wsum
    wdl = None
    total = eval_weight * eval_sum
    if wdl_weight > 0 and B['wdl_rows'].numel():
        valid = B['wdl_rows']
        bce = F.binary_cross_entropy_with_logits(out[valid], B['wdl_targets'][valid], reduction='none')
        wdl = (w[valid] * bce).sum() / w[valid].sum()
        total = total + wdl_weight * wdl * wsum
    return total, mse, wdl


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--net', default='net89perm.bin')
    ap.add_argument('--epochs', type=int, default=1)
    ap.add_argument('--lr', type=float, default=0.001)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--out', default='')
    ap.add_argument('--cuda-graph', action='store_true')
    ap.add_argument('--checkpoint-every', type=int, default=1)
    ap.add_argument('--save', default='')
    ap.add_argument('--resume', action='store_true')
    ap.add_argument('--patience', type=int, default=40)
    ap.add_argument('--min-delta', type=float, default=0.0001)
    ap.add_argument('--micro-rows', type=int, default=0,
                    help='If >0, accumulate the exact full-batch gradient in chunks of this many train rows.')
    ap.add_argument('--weight-decay', type=float, default=0.0)
    ap.add_argument('--device', default='auto', choices=['auto', 'cuda', 'rocm', 'xpu', 'mps', 'cpu'],
                    help='auto tries CUDA/ROCm, Intel XPU, Apple MPS, then CPU.')
    ap.add_argument('--seed', type=int, default=20261221)
    ap.add_argument('--eval-weight', type=float, default=1.0)
    ap.add_argument('--wdl-weight', type=float, default=0.1)
    ap.add_argument('--amp', default='off', choices=['off', 'bf16'])
    ap.add_argument('--vram-fraction', type=float, default=0.0,
                    help='If >0 (CUDA only): torch.cuda.set_per_process_memory_fraction(frac); hard VRAM allocator cap for this process.')
    ap.add_argument('--errors-out', default='')
    a = ap.parse_args()

    available = {
        'cuda': torch.cuda.is_available(),
        'xpu': hasattr(torch, 'xpu') and torch.xpu.is_available(),
        'mps': hasattr(torch.backends, 'mps') and torch.backends.mps.is_available(),
        'cpu': True,
    }
    requested = 'cuda' if a.device == 'rocm' else a.device
    if requested == 'auto':
        requested = next(k for k in ('cuda', 'xpu', 'mps', 'cpu') if available[k])
    if not available.get(requested, False):
        print('FUSION_ERROR ' + a.device + ' requested but unavailable', file=sys.stderr)
        return 2
    dev = torch.device(requested); backend = requested
    vramLimitEnforced = False
    if backend == 'cuda' and a.vram_fraction != 0.0:
        if not (0.0 < a.vram_fraction <= 1.0):
            print('FUSION_ERROR --vram-fraction must be in (0,1]', file=sys.stderr)
            return 2
        torch.cuda.set_per_process_memory_fraction(a.vram_fraction)
        vramLimitEnforced = True
    torch.manual_seed(a.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(a.seed)

    net_sha = hashlib.sha256(Path(a.net).read_bytes()).hexdigest()
    net = nt.read_net(a.net)
    all_rows, tr, val = load_rows(a.data, a.limit)
    if a.device == 'auto' and backend != 'cpu' and len(tr) < 512:
        print('auto: tiny training batch; selecting CPU to avoid accelerator launch overhead')
        dev = torch.device('cpu'); backend = 'cpu'
        vramLimitEnforced = False
    if not tr:
        print('FUSION_ERROR no train rows', file=sys.stderr)
        return 2
    t0 = time.perf_counter()
    useMicro = a.micro_rows > 0 and len(tr) > a.micro_rows
    Btrain = None if useMicro else encode_batch(tr, dev, weighted=True)
    Bval = encode_batch(val, dev, weighted=False) if val else None
    prepSec = time.perf_counter() - t0

    P = {k: nn.Parameter(torch.tensor(np.asarray(v, dtype=np.float32), device=dev)) for k, v in net.items()}
    opt = torch.optim.SGD(list(P.values()), lr=a.lr, weight_decay=a.weight_decay)
    startEpoch = 0; history = []
    if a.save and a.resume and Path(a.save).exists():
        ck = torch.load(a.save, map_location=dev, weights_only=False)
        if not isinstance(ck, dict) or ck.get('parentSha256') != net_sha:
            print('checkpoint parent changed or unknown; starting from active net')
            ck = None
        if ck is not None and ck.get('schema') == 'fusion-torch-checkpoint-v1':
            weights = ck['weights']; startEpoch = int(ck.get('epoch', 0)); history = list(ck.get('history', []))
            for k in P:
                if k not in weights:
                    raise RuntimeError('checkpoint missing ' + k)
                P[k].data.copy_(weights[k].to(dev))
            print('resumed from', a.save, 'after epoch', startEpoch)

    amp_on = a.amp == 'bf16' and backend == 'cuda'
    amp_ctx = (lambda: torch.autocast(device_type='cuda', dtype=torch.bfloat16)) if amp_on else contextlib.nullcontext
    tTrain = time.perf_counter()
    epochsRun = 0
    bestVal = None; bestEpoch = None; bestWeights = None; epochsWithoutImprovement = 0
    def step():
        opt.zero_grad(set_to_none=True)
        with amp_ctx():
            out = forward_prepared(P, Btrain, dev)
            train_terms = loss_terms(out, Btrain, a.eval_weight, a.wdl_weight)
        train_terms[0].backward()
        opt.step()
        val_terms = (None, None, None)
        if Bval is not None:
            with torch.no_grad():
                vout = forward_prepared(P, Bval, dev)
                val_terms = loss_terms(vout, Bval, a.eval_weight, a.wdl_weight)
        return (*train_terms, *val_terms)

    def step_micro():
        opt.zero_grad(set_to_none=True)
        lossSum = 0.0
        mseWeighted = 0.0
        wdlWeighted = 0.0
        haveWdl = False
        for i in range(0, len(tr), a.micro_rows):
            Bc = encode_batch(tr[i:i + a.micro_rows], dev, weighted=True)
            with amp_ctx():
                out = forward_prepared(P, Bc, dev)
                train_terms = loss_terms(out, Bc, a.eval_weight, a.wdl_weight)
            train_terms[0].backward()
            cw = float(Bc['weights'].sum().item())
            lossSum += float(train_terms[0].item())
            mseWeighted += float(train_terms[1].item()) * cw
            if train_terms[2] is not None:
                wdlWeighted += float(train_terms[2].item()) * cw
                haveWdl = True
            del out, train_terms, Bc
        opt.step()
        val_terms = (None, None, None)
        if Bval is not None:
            with torch.no_grad():
                vout = forward_prepared(P, Bval, dev)
                val_terms = loss_terms(vout, Bval, a.eval_weight, a.wdl_weight)
        mseTensor = torch.tensor(mseWeighted / weight_sum, device=dev)
        wdlTensor = torch.tensor(wdlWeighted / weight_sum, device=dev) if haveWdl else None
        return (torch.tensor(lossSum, device=dev), mseTensor, wdlTensor, *val_terms)

    # Shapes, SGD step size and data are fixed for this invocation. The first
    # three real updates warm up the capture stream. Capture records commands
    # without executing them, so epoch four needs exactly one replay too.
    capture = a.cuda_graph and backend == 'cuda' and a.epochs > 3 and not useMicro
    graph = None
    weight_sum = (max(1.0, float(sum(max(0.0, float(r.get('sampleWeight', 1.0))) for r in tr)))
                  if useMicro else max(1.0, float(Btrain['weights'].sum().item())))
    if capture:
        stream = torch.cuda.Stream()
        stream.wait_stream(torch.cuda.current_stream())
    for ep in range(a.epochs):
        if useMicro:
            terms = step_micro()
        elif not capture:
            terms = step()
        elif ep < 3:
            with torch.cuda.stream(stream):
                terms = step()
            torch.cuda.current_stream().wait_stream(stream)
        else:
            if graph is None:
                graph = torch.cuda.CUDAGraph()
                with torch.cuda.graph(graph, stream=stream):
                    terms = step()
            graph.replay()
        loss, mseLoss, wdlLoss, vloss, vmse, vwdl = terms
        epochsRun += 1
        epochNo = startEpoch + epochsRun
        valLoss = float(vloss.item()) / len(val) if vloss is not None else None
        valMse = float(vmse.item()) if vmse is not None else None
        valWdl = float(vwdl.item()) if vwdl is not None else None
        trainMean = float(loss.item()) / weight_sum
        entry = {'epoch': epochNo, 'trainLoss': trainMean, 'valLoss': valLoss,
                 'trainMse': float(mseLoss.item()), 'trainWdl': float(wdlLoss.item()) if wdlLoss is not None else None,
                 'valMse': valMse, 'valWdl': valWdl, 'lr': a.lr,
                 'trainRows': len(tr), 'valRows': len(val), 'elapsedSec': round(time.perf_counter() - tTrain, 4)}
        history.append(entry)
        if valLoss is not None:
            if bestVal is None or valLoss < bestVal - a.min_delta:
                bestVal = valLoss
                bestEpoch = epochNo
                bestWeights = {k: P[k].detach().clone() for k in P}
                epochsWithoutImprovement = 0
            else:
                epochsWithoutImprovement += 1
        print('epoch', epochNo, 'loss', f'{entry["trainLoss"]:.8f}', 'mse', f'{entry["trainMse"]:.8f}',
              'wdl', 'n/a' if entry['trainWdl'] is None else f'{entry["trainWdl"]:.6f}',
              'val_loss', 'n/a' if valLoss is None else f'{valLoss:.8f}',
              't', round(time.perf_counter() - tTrain, 3), 's')
        if a.patience > 0 and epochsWithoutImprovement >= a.patience:
            print('early stop at epoch', epochNo, 'best epoch', bestEpoch, 'best val_loss', bestVal)
            break
        if a.save and (epochsRun == a.epochs or epochsRun % max(1, a.checkpoint_every) == 0):
            tmp = str(a.save) + '.tmp'
            torch.save({'schema': 'fusion-torch-checkpoint-v1', 'parentSha256': net_sha, 'weights': {k: P[k].detach().cpu() for k in P},
                        'epoch': epochNo, 'history': history, 'savedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}, tmp)
            Path(tmp).replace(a.save)

    # Export the best-validation weights, not whichever weights happened to be
    # latest when the epoch budget/early-stopping rule stopped training.
    if bestWeights is not None:
        for k in P:
            P[k].data.copy_(bestWeights[k])
    # Per-row absolute errors for the next cycle's hard-example priorities.
    errorsPath = a.errors_out or ''
    if errorsPath and not useMicro:
        with torch.no_grad():
            finalOut = forward_prepared(P, Btrain, dev)
            absErr = (finalOut - Btrain['targets']).abs().detach().cpu().tolist()
        errors = {fen_key(r['fen']): float(e) for r, e in zip(tr, absErr)}
        tmp = errorsPath + '.tmp'
        Path(tmp).write_text(json.dumps({'schema': 'fusion-train-errors-v1', 'epoch': startEpoch + epochsRun,
                                         'keys': len(errors), 'meanAbsError': float(np.mean(absErr)) if absErr else None,
                                         'errors': errors}), encoding='utf-8')
        Path(tmp).replace(errorsPath)

    if a.out:
        nt.write_net({k: P[k].detach().cpu().numpy() for k in P}, a.out)
        print('wrote', a.out)

    trainSec = max(1e-9, time.perf_counter() - tTrain)
    vram = int(torch.cuda.max_memory_allocated(dev)) if backend == 'cuda' else None
    if useMicro:
        weights = np.asarray([max(0.0, float(r.get('sampleWeight', 1.0))) for r in tr], dtype=np.float32)
    else:
        weights = Btrain['weights'].detach().cpu().numpy()
    metrics = {
        'schema': 'fusion-train-metrics-v2', 'parentSha256': net_sha, 'backend': backend,
        'deviceName': (torch.cuda.get_device_name(0) if backend == 'cuda'
                       else torch.xpu.get_device_name(0) if backend == 'xpu'
                       else 'Apple MPS' if backend == 'mps' else 'cpu'),
        'rows': len(all_rows), 'trainRows': len(tr), 'valRows': len(val),
        'epochsRequested': a.epochs, 'epochsRun': epochsRun, 'epoch': startEpoch + epochsRun, 'epochsStart': startEpoch,
        'bestEpoch': bestEpoch, 'bestValLoss': bestVal, 'earlyStopped': epochsRun < a.epochs,
        'lr': a.lr, 'evalWeight': a.eval_weight, 'wdlWeight': a.wdl_weight, 'seed': a.seed,
        'amp': 'bf16' if amp_on else 'off', 'precomputedSparseIndices': True, 'cudaGraph': graph is not None,
        'trainLoss': history[-1]['trainLoss'] if history else None, 'valLoss': history[-1]['valLoss'] if history else None,
        'trainMse': history[-1]['trainMse'] if history else None, 'trainWdl': history[-1]['trainWdl'] if history else None,
        'valMse': history[-1].get('valMse') if history else None, 'valWdl': history[-1].get('valWdl') if history else None,
        'losses': [h['trainLoss'] for h in history], 'valLosses': [h['valLoss'] for h in history],
        'history': history, 'prepSec': round(prepSec, 4), 'trainSec': round(trainSec, 4),
        'rowsPerSec': round(len(tr) * epochsRun / trainSec, 2), 'samplesPerSec': round(len(tr) * epochsRun / trainSec, 2),
        'checkpoint': a.save or None, 'candidate': a.out or None, 'errorsOut': errorsPath or None,
        'vramPeakBytes': vram, 'vramFraction': a.vram_fraction if vramLimitEnforced else None,
        'vramLimitEnforced': vramLimitEnforced, 'torch': torch.__version__,
        'weightedObjective': {'rows': int(len(weights)), 'weightSum': float(weights.sum()),
                              'weightMin': float(weights.min()) if len(weights) else None,
                              'weightMax': float(weights.max()) if len(weights) else None,
                              'weightMean': float(weights.mean()) if len(weights) else None,
                              'wdlRows': (int(Btrain['wdl_valid'].sum().item()) if Btrain is not None else
                                          sum(1 for r in tr if r.get('target') is not None)),
                              'featureCount': (int(Btrain['featureCount']) if Btrain is not None else 0)},
    }
    print('rows', len(tr), 'val_rows', len(val), 'total', round(time.perf_counter() - t0, 3), 's')
    print('FUSION_METRICS ' + json.dumps(metrics))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
