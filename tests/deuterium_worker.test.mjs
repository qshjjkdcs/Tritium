import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/deuterium-email-relay/index.js';

const uuid = () => crypto.randomUUID();

function fakeKV() {
  const m = new Map();
  return {
    m,
    async get(k, type) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
  };
}

function call(method, body, headers = {}) {
  return new Request('https://relay.workers.dev/v1/games', {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('email relay: bearer auth, one email per submission, idempotence, proof-bound withdrawal', async () => {
  const token = 't'.repeat(40);
  const env = {
    DEUTERIUM_INGEST_TOKEN: token,
    RESEND_API_KEY: 're_test',
    MAIL_TO: 'cymevan@gmail.com',
    DEUTERIUM_RECEIPTS: fakeKV(),
  };
  const sent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    sent.push({ url: String(url), opts });
    return new Response('{}', { status: 200 });
  };
  try {
    const secret = uuid();
    const id = uuid();
    const data = { schema: 1, consent: 'deuterium-https-v1', testerId: uuid(), submissionId: id, pgn: '1. e4 e5 *' };
    const body = { data, secret };

    let r = await worker.fetch(call('POST', body), env);
    assert.equal(r.status, 403); // no bearer

    r = await worker.fetch(call('POST', body, { authorization: 'Bearer ' + token }), env);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { submissionId: id, status: 'received' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.resend.com/emails');
    const mail = JSON.parse(sent[0].opts.body);
    assert.match(mail.subject, /Deuterium game/);
    assert.equal(mail.to, 'cymevan@gmail.com');
    assert.ok(mail.attachments[0].filename.includes(id));

    // Exact retry: no second email.
    r = await worker.fetch(call('POST', body, { authorization: 'Bearer ' + token }), env);
    assert.equal(r.status, 200);
    assert.equal(sent.length, 1);

    // Same id with a different proof -> conflict.
    r = await worker.fetch(call('POST', { ...body, secret: uuid() }, { authorization: 'Bearer ' + token }), env);
    assert.equal(r.status, 409);

    // Withdraw: wrong proof forbidden; right proof tombstones; re-upload rejected.
    r = await worker.fetch(call('DELETE', { submissionId: id, secret: uuid() }), env);
    assert.equal(r.status, 403);
    r = await worker.fetch(call('DELETE', { submissionId: id, secret }), env);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).status, 'deleted');
    r = await worker.fetch(call('POST', body, { authorization: 'Bearer ' + token }), env);
    assert.equal(r.status, 409);
    assert.equal(sent.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
