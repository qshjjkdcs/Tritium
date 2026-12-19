// Promotion gate for the self-training pipeline: from uci_match records
// (engine A = champion, engine B = candidate) compute the candidate's paired
// scores and decide accept/reject with the paired bootstrap CI.
import { bootstrap } from './paired_score.mjs';

export function candidatePoints(record) {
  const r = record.result;
  if (r === '1-0') return record.aIsWhite ? 0 : 1;
  if (r === '0-1') return record.aIsWhite ? 1 : 0;
  if (r === '1/2-1/2') return 0.5;
  throw new Error('unknown result: ' + r);
}

export function candidatePairScores(records) {
  if (records.length % 2) throw new Error('need complete colour-reversed pairs');
  const out = [];
  for (let i = 0; i < records.length; i += 2) {
    if (records[i].aIsWhite === records[i + 1].aIsWhite) throw new Error('pair is not colour-reversed');
    out.push(candidatePoints(records[i]) + candidatePoints(records[i + 1]));
  }
  return out;
}

// Accept only when the candidate's 95% paired-bootstrap Elo lower bound is > 0.
export function acceptance(pairScores) {
  const s = bootstrap(pairScores);
  return { accepted: !s.degenerate && s.elo95[0] > 0, ...s };
}
