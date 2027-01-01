import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NNUE_BYTES } from '../tools/fusion_registry.mjs';

// Exercise the real worker entry point with a completed-run fixture and a
// stub cycle subprocess. The short deadline prevents any self-play launches.
function runWorker(t, options, backend, fail = false) {
  const root = mkdtempSync(join(tmpdir(), 'fusion-worker-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const script of ['worker', 'control', 'registry', 'hparam_search']) {
    const name = 'fusion_' + script + '.mjs';
    copyFileSync(new URL('../tools/' + name, import.meta.url), join(root, name));
  }
  const cyclePath = join(root, 'cycle-args.json');
  const cycleScript = [
    "import { writeFileSync } from 'node:fs';",
    "import { join } from 'node:path';",
    "const args = process.argv.slice(2);",
    "const arg = key => args.includes(key) ? args[args.indexOf(key) + 1] : null;",
    "writeFileSync('cycle-args.json', JSON.stringify(args));",
    "if (" + fail + ") process.exit(1);",
    "const backend = " + JSON.stringify(backend) + ";",
    "const fraction = backend === 'cuda' ? Number(arg('--vram-fraction')) : null;",
    "const trainer = { backend, vramFraction: fraction, vramLimitEnforced: fraction > 0 };",
    "writeFileSync(join(arg('--outdir'), 'cycle-report.json'), JSON.stringify({ decision: 'trained-not-validated', trainer }));",
  ].join('\n');
  writeFileSync(join(root, 'fusion_cycle.mjs'), cycleScript);
  const baseNet = join(root, 'base.bin');
  writeFileSync(baseNet, Buffer.alloc(NNUE_BYTES));
  writeFileSync(join(root, 'Tritium.exe'), '');
  const pending = join(root, 'runs', 'lane0', 'run-fixture');
  mkdirSync(pending, { recursive: true });
  writeFileSync(join(pending, 'dataset.jsonl'), '');
  writeFileSync(join(pending, 'selfplay.meta.json'), '{}');

  mkdirSync(join(root, 'runs', 'gpu-cycle'));
  writeFileSync(join(root, 'runs', 'gpu-cycle', 'last-train.json'), JSON.stringify({
    backend: 'cuda', vramLimitEnforced: true, vramFraction: 0.2,
  }));

  const child = spawnSync(process.execPath, [
    join(root, 'fusion_worker.mjs'), '--python', process.execPath, '--base-net', baseNet,
    '--targets', 'tritium', '--dir', 'runs', '--minutes', '0.03',
    '--cycle-reserve-sec', '1', '--gpu-probe', '0', '--jobcap', '0', '--sync', '0', ...options,
  ], { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.ifError(child.error);
  assert.equal(child.status, fail ? 1 : 0, child.stderr);
  assert.equal(child.signal, null);
  const status = JSON.parse(readFileSync(join(root, 'fusion-status.json'), 'utf8'));
  assert.equal(status.state, fail ? 'error' : 'completed');
  assert.equal(status.gpuBudgetEnforced, false);
  return {
    status,
    args: existsSync(cyclePath) ? JSON.parse(readFileSync(cyclePath, 'utf8')) : [],
  };
}

test('worker forwards the slider and reports the confirmed CUDA allocator cap', t => {
  const { status, args } = runWorker(t, ['--gpu', '40'], 'cuda');
  assert.equal(args[args.indexOf('--vram-fraction') + 1], '0.4');
  assert.equal(status.requestedVramFraction, 0.4);
  assert.equal(status.confirmedVramFraction, 0.4);
  assert.equal(status.trainer.vramLimitEnforced, true);
});

test('worker forwards the stricter override and leaves confirmation empty on CPU fallback', t => {
  const { status, args } = runWorker(t, ['--gpu', '40', '--vram-fraction', '0.2'], 'cpu');
  assert.equal(args[args.indexOf('--vram-fraction') + 1], '0.2');
  assert.equal(status.requestedVramFraction, 0.2);
  assert.equal(status.confirmedVramFraction, null);
  assert.equal(status.trainer.vramLimitEnforced, false);
});

test('a zero slider disables the worker cycle by default', t => {
  const { status, args } = runWorker(t, ['--gpu', '0', '--device', 'cuda', '--vram-fraction', '0.2'], 'cuda');
  assert.deepEqual(args, []);
  assert.equal(status.gpuCycle, 'disabled');
  assert.equal(status.requestedVramFraction, null);
  assert.equal(status.confirmedVramFraction, null);
});

test('explicit CPU training takes precedence over a CUDA device argument', t => {
  const { status, args } = runWorker(t, ['--gpu', '40', '--cpu-train', '1', '--device', 'cuda'], 'cpu');
  assert.equal(args[args.indexOf('--device') + 1], 'cpu');
  assert.equal(args.includes('--vram-fraction'), false);
  assert.equal(status.confirmedVramFraction, null);
});

test('a failed cycle cannot confirm a saved CUDA cap', t => {
  const { status, args } = runWorker(t, ['--gpu', '20'], 'cuda', true);
  assert.ok(args.includes('--vram-fraction'));
  assert.equal(status.requestedVramFraction, 0.2);
  assert.equal(status.confirmedVramFraction, null);
});
