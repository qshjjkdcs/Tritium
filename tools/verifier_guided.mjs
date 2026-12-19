// Verifier-guided training v1 (LLM training technique #44): keep training
// candidates only when a verifier approves them, and measure agreement.

export function filterVerified(samples, verify) {
  const kept = [];
  for (const s of samples) {
    const v = verify(s);
    const pass = v && typeof v === 'object' ? !!v.pass : !!v;
    if (pass) kept.push(s);
  }
  return kept;
}

export function verifierAgreement(samples, verify, label) {
  if (!samples.length) return 0;
  let agree = 0;
  for (const s of samples) {
    const v = verify(s);
    const pass = v && typeof v === 'object' ? !!v.pass : !!v;
    if (pass === !!label(s)) agree++;
  }
  return agree / samples.length;
}
