// Fusion cycle orchestrator (step 1 of the approved pipeline):
// self-play run dir -> searchCp/outcome labelling -> train-split filter -> CUDA Torch training (checkpoint) -> report.
// Usage: node tools/fusion_cycle.mjs --run <selfplayRunDir> --engine <Tritium.exe> --python <python.exe> \
//        [--net net89perm.bin] [--outdir fusion-cycle] [--depth 5] [--epochs 1] [--lr 0.001]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? process.argv[i + 1] : d; };
const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const toolsDir = resolve(here);
const run = resolve(arg('run'));
const engine = resolve(arg('engine', './Tritium.exe'));
const python = arg('python', 'python');
const net = resolve(arg('net', 'net89perm.bin'));
const outdir = resolve(arg('outdir', 'fusion-cycle'));
const depth = arg('depth', '5');
const epochs = arg('epochs', '1');
const lr = arg('lr', '0.001');
const limit = arg('limit', '100000');
mkdirSync(outdir, { recursive: true });
const labelled = join(outdir, 'labelled.jsonl');
const train = join(outdir, 'train.jsonl');
const ckpt = join(outdir, 'trainer.pt');
const candidate = join(outdir, 'candidate.bin');
const report = join(outdir, 'cycle-report.json');

const r1 = spawnSync(process.execPath, [join(here, 'fusion_label_search.mjs'), '--dataset', join(run, 'dataset.jsonl'),
  '--meta', join(run, 'selfplay.meta.json'), '--out', labelled, '--depth', depth, '--limit', limit, '--engine', engine], { encoding: 'utf8' });
if (r1.status !== 0) { console.error(r1.stderr); process.exit(1); }
console.log(r1.stdout.trim());

const rows = readFileSync(labelled, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
const tr = rows.filter(r => r.split === 'train');
writeFileSync(train, tr.map(r => JSON.stringify(r)).join('\n') + '\n');
if (!tr.length) { console.error('no train-split labelled rows in', run); process.exit(2); }

const args = [join(here, 'fusion_torch_train.py'), '--data', train, '--net', net, '--epochs', epochs, '--lr', lr,
  '--out', candidate, '--save', ckpt];
if (existsSync(ckpt)) args.push('--resume');
const r2 = spawnSync(python, args, { encoding: 'utf8' });
process.stdout.write(r2.stdout || ''); process.stderr.write(r2.stderr || '');
if (r2.status !== 0) process.exit(r2.status || 1);

const losses = [...(r2.stdout || '').matchAll(/epoch \d+ loss ([0-9.eE+-]+)/g)].map(m => Number(m[1]));
const rep = { cycle: 'tritium-selfplay->label->torch', run, rows: rows.length, trainRows: tr.length,
  depth: Number(depth), epochs: Number(epochs), losses, candidate, checkpoint: ckpt };

// Candidate validation: reload via numpy read_net and compare mean abs output change on a few rows.
const pyv = 'import sys; sys.path.insert(0, r"' + toolsDir + '"); import nnue_train as nt, numpy as np\n' +
  'a=nt.read_net(r"' + net + '"); b=nt.read_net(r"' + candidate + '")\n' +
  'rows=[__import__("json").loads(l) for l in open(r"' + train + '", encoding="utf-8")][:16]\n' +
  'ds=[]\n' +
  'for r in rows:\n' +
  ' f=nt.fen_features(r["fen"]); k=nt.bucket_of(r["fen"]); ds.append(abs(nt.forward(a,f,k)[0]-nt.forward(b,f,k)[0]))\n' +
  'print("max_abs_eval_change", max(ds) if ds else 0)\n';
const verifyPath = join(outdir, 'verify_candidate.py');
writeFileSync(verifyPath, pyv);
const r3 = spawnSync(python, [verifyPath], { encoding: 'utf8' });
if (r3.status === 0) rep.validation = r3.stdout.trim();
rep.at = new Date().toISOString();
writeFileSync(report, JSON.stringify(rep, null, 2));
console.log(JSON.stringify(rep));
