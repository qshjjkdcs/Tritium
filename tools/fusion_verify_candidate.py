"""Reload a candidate NNUE with numpy and compare its raw evaluation to the base net.

Usage: python tools/fusion_verify_candidate.py BASE_NET CANDIDATE_NET LABELLED_JSONL [SAMPLE]
Prints one JSON line. This is a reload/shape/finiteness check, NOT a strength gate;
strength is decided by tools/fusion_validate.mjs in real engine matches.
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nnue_train as nt

if len(sys.argv) < 4:
    raise SystemExit('usage: fusion_verify_candidate.py BASE_NET CANDIDATE_NET LABELLED_JSONL [SAMPLE]')
base_path, candidate_path, labelled = sys.argv[1:4]
limit = int(sys.argv[4]) if len(sys.argv) > 4 else 32
base = nt.read_net(base_path)
cand = nt.read_net(candidate_path)
rows = []
with open(labelled, encoding='utf-8') as f:
    for line in f:
        if line.strip():
            rows.append(json.loads(line))
# Prefer held-out positions for the sanity read; fall back to any rows.
sample = [r for r in rows if r.get('split') == 'val'][:limit]
if not sample:
    sample = rows[:limit]
deltas = []
for r in sample:
    feat = nt.fen_features(r['fen'])
    bucket = nt.bucket_of(r['fen'])
    a = float(nt.forward(base, feat, bucket)[0])
    b = float(nt.forward(cand, feat, bucket)[0])
    if not (math.isfinite(a) and math.isfinite(b)):
        raise ValueError('non-finite evaluation for ' + r['fen'])
    deltas.append(abs(a - b))
print(json.dumps({'schema': 'fusion-reload-check-v1', 'sampleRows': len(deltas),
                  'maxAbsEvalChange': max(deltas) if deltas else 0.0,
                  'meanAbsEvalChange': sum(deltas) / len(deltas) if deltas else 0.0,
                  'changedSamples': sum(1 for d in deltas if d > 0)}))
