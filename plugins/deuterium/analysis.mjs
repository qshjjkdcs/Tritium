import { createHash } from 'node:crypto';

export const ANALYSIS_REQUEST_SCHEMA = 'deuterium-analysis-request-v1';
export const ANALYSIS_RESULT_SCHEMA = 'deuterium-analysis-result-v1';

const PERSPECTIVES = ['side-to-move', 'white', 'black'];
const sha256 = text => createHash('sha256').update(text).digest('hex');

export function parseEngineVersion(name) {
  if (typeof name !== 'string') return null;
  const match = /^Tritium(?:\s+(\S+))?$/.exec(name.trim());
  return match && match[1] ? match[1] : null;
}

export function engineIdentity(engine) {
  if (!engine || typeof engine.name !== 'string' || !engine.name.trim())
    throw new Error('Engine identity requires a name');
  const version = typeof engine.version === 'string' && engine.version.trim()
    ? engine.version.trim() : parseEngineVersion(engine.name);
  const identity = { name: engine.name.trim(), version: version ?? null,
    multiPvLimit: Number.isSafeInteger(engine.multiPvLimit) ? engine.multiPvLimit : null };
  if (typeof engine.binarySha256 === 'string' && /^[a-f0-9]{64}$/.test(engine.binarySha256))
    identity.binarySha256 = engine.binarySha256;
  if (typeof engine.modelSha256 === 'string' && /^[a-f0-9]{64}$/.test(engine.modelSha256))
    identity.modelSha256 = engine.modelSha256;
  if (typeof engine.configSha256 === 'string' && /^[a-f0-9]{64}$/.test(engine.configSha256))
    identity.configSha256 = engine.configSha256;
  return identity;
}

export function createAnalysisRequest({ position, depth, multipv = 1,
  perspective = 'side-to-move' }) {
  if (typeof position !== 'string' || !position.trim() || position.length > 100000)
    throw new Error('Analysis request needs a position command');
  if (!Number.isSafeInteger(depth) || depth < 1 || depth > 100)
    throw new Error('Analysis depth must be an integer from 1 to 100');
  if (!Number.isSafeInteger(multipv) || multipv < 1)
    throw new Error('MultiPV must be a positive integer');
  if (!PERSPECTIVES.includes(perspective))
    throw new Error('Invalid analysis perspective');
  return Object.freeze({ schema: ANALYSIS_REQUEST_SCHEMA, position: position.trim(),
    depth, multipv, perspective });
}

export function validateAnalysisRequest(request) {
  if (!request || request.schema !== ANALYSIS_REQUEST_SCHEMA)
    throw new Error('Not a ' + ANALYSIS_REQUEST_SCHEMA + ' record');
  createAnalysisRequest(request);
  return request;
}

export function analysisRequestKey(request) {
  const r = validateAnalysisRequest(request);
  return sha256([r.position, r.depth, r.multipv, r.perspective].join('\n'));
}

export function analysisFingerprint(engine, request) {
  const r = validateAnalysisRequest(request);
  return sha256(JSON.stringify([engineIdentity(engine), r]));
}

export function createAnalysisRecord(engine, request, lines, { analyzedAt = null } = {}) {
  const identity = engineIdentity(engine);
  const r = validateAnalysisRequest(request);
  if (identity.multiPvLimit !== null && r.multipv > identity.multiPvLimit)
    throw new Error('Insufficient MultiPV capacity');
  if (!Array.isArray(lines) || lines.length > 10000
      || lines.some(line => typeof line !== 'string' || line.length > 32768))
    throw new Error('Invalid UCI analysis lines');
  const best = [...lines].reverse().find(line => /^bestmove\s/.test(line));
  return { schema: ANALYSIS_RESULT_SCHEMA, engine: identity, request: r,
    analyzedAt, bestMove: best ? best.split(/\s+/)[1] ?? null : null,
    uciLines: [...lines] };
}

export function validateAnalysisRecord(record) {
  if (!record || record.schema !== ANALYSIS_RESULT_SCHEMA)
    throw new Error('Not a ' + ANALYSIS_RESULT_SCHEMA + ' record');
  if (!Array.isArray(record.uciLines) || !record.engine?.name)
    throw new Error('Malformed analysis record');
  validateAnalysisRequest(record.request);
  return record;
}
