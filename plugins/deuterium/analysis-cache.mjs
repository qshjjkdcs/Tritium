import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { analysisFingerprint, createAnalysisRecord, validateAnalysisRecord,
  validateAnalysisRequest } from './analysis.mjs';

export function defaultAnalysisCacheRoot() {
  return join(homedir(), '.deuterium', 'v1', 'analysis');
}

export function hasConfirmedModelIdentity(engine) {
  return Boolean(engine && typeof engine.modelSha256 === 'string'
    && /^[a-f0-9]{64}$/.test(engine.modelSha256));
}

export function analysisCacheMode(engine, cacheRoot) {
  if (!cacheRoot) return 'disabled';
  return hasConfirmedModelIdentity(engine) ? 'shared-local' : 'disabled-unverified-model';
}

export function analysisCachePath(engine, request, root = defaultAnalysisCacheRoot()) {
  const fingerprint = analysisFingerprint(engine, request);
  return join(root, fingerprint.slice(0, 2), fingerprint + '.json');
}

export async function readCachedAnalysis(engine, request, { root = defaultAnalysisCacheRoot() } = {}) {
  if (!hasConfirmedModelIdentity(engine)) return null;
  const fingerprint = analysisFingerprint(engine, request);
  const path = analysisCachePath(engine, request, root);
  let text;
  try { text = await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const record = validateAnalysisRecord(JSON.parse(text));
  if (analysisFingerprint(record.engine, record.request) !== fingerprint)
    throw new Error('Analysis cache fingerprint mismatch');
  return record;
}

export async function writeCachedAnalysis(engine, request, record,
  { root = defaultAnalysisCacheRoot() } = {}) {
  const r = validateAnalysisRequest(request);
  validateAnalysisRecord(record);
  if (!hasConfirmedModelIdentity(engine))
    throw new Error('Persistent analysis cache requires a confirmed model identity');
  if (analysisFingerprint(record.engine, record.request) !== analysisFingerprint(engine, r))
    throw new Error('Analysis record does not match the cache key');
  const path = analysisCachePath(engine, r, root);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
  return record;
}

export async function searchWithAnalysisCache(engine, request,
  { root = defaultAnalysisCacheRoot() } = {}) {
  const r = validateAnalysisRequest(request);
  if (!hasConfirmedModelIdentity(engine)) {
    const lines = await engine.search(r.position, r.multipv, r.depth);
    return createAnalysisRecord(engine, r, lines);
  }
  const cached = await readCachedAnalysis(engine, r, { root });
  if (cached) return cached;
  const lines = await engine.search(r.position, r.multipv, r.depth);
  const record = createAnalysisRecord(engine, r, lines);
  await writeCachedAnalysis(engine, r, record, { root });
  return record;
}
