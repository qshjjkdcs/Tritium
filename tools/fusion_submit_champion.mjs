// Issue-driven Fusion champion submission validator.
// A GitHub issue titled "[Fusion champion]" supplies a candidate URL and SHA-256.
// Build the Linux engine first, then run this script from the repo root with
// ISSUE_BODY, ISSUE_NUMBER, GITHUB_REPOSITORY and GITHUB_TOKEN in the environment.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NNUE_BYTES } from './fusion_registry.mjs';

async function main() {
  const body = process.env.ISSUE_BODY || '';
  const issue = process.env.ISSUE_NUMBER || '';
  const repo = process.env.GITHUB_REPOSITORY || '';
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  const engine = process.env.FUSION_SUBMIT_ENGINE || './Tritium';
  const sha256 = (b) => createHash('sha256').update(b).digest('hex');
  const api = `https://api.github.com/repos/${repo}/issues/${issue}/comments`;
  const headers = { 'User-Agent': 'tritium-fusion-submit', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const comment = async (text) => {
    if (!token || !issue) return;
    await fetch(api, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text }) });
  };
  const reject = async (msg) => {
    console.log('SUBMISSION_REJECTED ' + msg);
    await comment('Fusion champion submission rejected: ' + msg);
    process.exitCode = 0;
  };

  const urlMatch = body.match(/https:\/\/[^\s<>"')\]]+/);
  const shaMatch = body.match(/\b[a-fA-F0-9]{64}\b/);
  if (!urlMatch) return reject('no HTTPS candidate URL in the issue body');
  if (!shaMatch) return reject('no SHA-256 in the issue body');
  const url = urlMatch[0].replace(/[.,;]+$/, '');
  let host;
  try { host = new URL(url).hostname; } catch { return reject('invalid candidate URL'); }
  if (!(host === 'github.com' || host.endsWith('.github.com') || host.endsWith('.githubusercontent.com')))
    return reject('candidate URL must be hosted on github.com or githubusercontent.com');
  const expected = shaMatch[0].toLowerCase();
  let res;
  try { res = await fetch(url); } catch (e) { return reject('candidate download failed: ' + e.message); }
  if (!res.ok) return reject('candidate download HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== NNUE_BYTES) return reject(`candidate size ${buf.length} != ${NNUE_BYTES}`);
  if (sha256(buf) !== expected) return reject('candidate SHA-256 mismatch');

  const root = mkdtempSync(join(tmpdir(), 'fusion-submit-'));
  const candidate = join(root, 'candidate.bin');
  const stateDir = join(root, 'nnue');
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(candidate, buf);
  const v = spawnSync(process.execPath, ['tools/fusion_validate.mjs', '--state-dir', stateDir, '--base-net',
    'net89perm.bin', '--candidate', candidate, '--engine', engine, '--games', '32'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const line = (v.stdout || '').trim().split(/\r?\n/).reverse().find(l => l.startsWith('FUSION_VALIDATION '));
  if (!line || v.status !== 0) {
    rmSync(root, { recursive: true, force: true });
    return reject('validation did not produce a result: ' + ((v.stderr || '').slice(-300) || 'exit ' + v.status));
  }
  const report = JSON.parse(line.slice('FUSION_VALIDATION '.length));
  const g = report.gate || {};
  if (!g.accepted) {
    const msg = g.score === undefined
      ? `${report.decision || 'rejected'} · ${report.reason || 'no gate result'}`
      : `gate: ${g.reason || 'rejected'} · score ${g.score} · Elo ${g.elo} · 95% CI ${JSON.stringify(g.elo95)} · ${g.winsChampion}W/${g.winsCandidate}L/${g.draws}D`;
    rmSync(root, { recursive: true, force: true });
    return reject(msg);
  }
  const p = spawnSync(process.execPath, ['tools/fusion_sync.mjs', 'push', '--pipeline', 'tritium', '--state-dir', stateDir], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (p.status !== 0) {
    rmSync(root, { recursive: true, force: true });
    return reject('champion accepted but shared publish failed: ' + ((p.stderr || '').slice(-300)));
  }
  console.log('SUBMISSION_ACCEPTED candidate ' + sha256(buf) + ' shared champion published');
  await comment('✅ Fusion champion accepted and published to the shared tritium namespace. SHA-256: `' + sha256(buf) + '`');
  rmSync(root, { recursive: true, force: true });
}
main().catch((e) => { console.error('fusion_submit_champion: ' + (e && e.message || e)); process.exitCode = 1; });
