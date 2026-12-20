// Cloudflare Worker: Deuterium HTTPS ingest -> email relay.
//
// Same /v1/games contract as tools/deuterium_ingest.mjs, but instead of a local
// SQLite database the accepted submission is emailed (Resend) to the owner's
// inbox. Receipts / withdrawal proofs live in a KV namespace.
//
// Secrets (wrangler secret put): DEUTERIUM_INGEST_TOKEN, RESEND_API_KEY
// Vars (wrangler.toml): MAIL_TO (default cymevan@gmail.com), MAIL_FROM
// KV binding: DEUTERIUM_RECEIPTS

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const MAX_BODY = 32768;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

async function sha256hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function sendEmail(env, id, data) {
  const text = JSON.stringify(data, null, 2);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.RESEND_API_KEY },
    body: JSON.stringify({
      from: env.MAIL_FROM || 'Deuterium <onboarding@resend.dev>',
      to: env.MAIL_TO || 'cymevan@gmail.com',
      subject: 'Deuterium game ' + id,
      text: 'Deuterium submission ' + id + '\n\n' + text,
      attachments: [{ filename: 'deuterium-' + id + '.json', content: toBase64(text) }],
    }),
  });
  return response.ok;
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname !== '/v1/games' || !['POST', 'DELETE'].includes(request.method)) return json({}, 404);
      const upload = request.method === 'POST';
      if (upload && request.headers.get('authorization') !== 'Bearer ' + env.DEUTERIUM_INGEST_TOKEN) return json({}, 403);
      if (request.headers.get('content-type') !== 'application/json') return json({}, 415);
      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({}, 413);

      let body;
      try { body = JSON.parse(raw); } catch { return json({}, 400); }
      const id = upload ? body?.data?.submissionId : body?.submissionId;
      if (typeof body?.secret !== 'string' || !uuid.test(body.secret) ||
          typeof id !== 'string' || !uuid.test(id)) return json({}, 400);
      const proof = await sha256hex(body.secret);
      const key = 'game:' + id;
      const stored = await env.DEUTERIUM_RECEIPTS.get(key, 'json');

      if (upload) {
        const data = body.data;
        if (!data || data.schema !== 1 || typeof data.pgn !== 'string' || typeof data.testerId !== 'string') return json({}, 400);
        if (stored && stored.proof !== proof) return json({}, 409);
        if (stored && stored.status === 'deleted') return json({}, 409);
        if (!stored) {
          if (!env.RESEND_API_KEY || !env.RESEND_API_KEY.startsWith('re_')) return json({}, 500);
          const sent = await sendEmail(env, id, data);
          if (!sent) return json({}, 502);
          await env.DEUTERIUM_RECEIPTS.put(key, JSON.stringify({ proof, status: 'received', receivedAt: new Date().toISOString() }));
        }
        return json({ submissionId: id, status: 'received' });
      }

      // DELETE: proof-bound tombstone. An email already delivered cannot be
      // recalled by the relay - the operator must delete the inbox copy.
      if (stored && stored.proof !== proof) return json({}, 403);
      await env.DEUTERIUM_RECEIPTS.put(key, JSON.stringify({ proof, status: 'deleted' }));
      return json({ submissionId: id, status: 'deleted' });
    } catch {
      return json({}, 400);
    }
  },
};
