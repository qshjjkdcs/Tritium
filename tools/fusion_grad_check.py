import sys, json
sys.path.insert(0, 'tools')
import numpy as np, torch
import nnue_train as nt
import fusion_torch_train as ft
net = nt.read_net('net89perm.bin')
rows = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8') if l.strip()]
feats = [nt.fen_features(r['fen']) for r in rows]
bkts = np.array([nt.bucket_of(r['fen']) for r in rows], dtype=np.int64)
dev = torch.device('cuda')
ft.TARGETS = torch.tensor([r['searchCp']*2.4/400 for r in rows], dtype=torch.float32, device=dev)
P = {k: torch.nn.Parameter(torch.tensor(np.asarray(v, dtype=np.float32), device=dev)) for k,v in net.items()}
loss = ft.forward_batch(P, feats, bkts); loss.backward()
npg = np.zeros(8)
for r,f,b in zip(rows, feats, bkts):
    out,_ = nt.forward(net, f, int(b)); s = r['searchCp']*2.4/400
    npg[b] += out - s
print('torch L3B grad', [round(float(x),4) for x in P['L3B'].grad.cpu().numpy()])
print('numpy analytic ', [round(float(x),4) for x in npg])
