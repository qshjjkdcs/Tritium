// Local HTTP reference API for the draft Fusion Mobile worker protocol.
// Reference only: no TLS, production auth, signatures, quotas or multi-host deployment.
import http from 'node:http';

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': body.length });
  res.end(body);
}
function readJson(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('payload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('invalid JSON')); } });
    req.on('error', reject);
  });
}
function bearer(req) { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : ''; }

export function createMobileApiServer(coordinator, { rateLimitPerMinute = 60, now = () => Date.now(), adminToken = '' } = {}) {
  const buckets = new Map();
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true });
      if (req.method === 'POST' && url.pathname === '/api/fusion/v1/workers/register') {
        return sendJson(res, 201, coordinator.register(await readJson(req)));
      }
      const token = bearer(req);
      if (!token) return sendJson(res, 401, { error: 'missing bearer token' });
      if (url.pathname.startsWith('/api/fusion/v1/admin/')) {
        if (!adminToken || token !== adminToken) return sendJson(res, 401, { error: 'admin authorization required' });
        if (req.method === 'POST' && url.pathname === '/api/fusion/v1/admin/tasks') {
          const taskId = coordinator.enqueue(await readJson(req));
          return sendJson(res, 201, { taskId });
        }
        const review = url.pathname.match(/^\/api\/fusion\/v1\/admin\/tasks\/([^/]+)\/review$/);
        if (req.method === 'POST' && review) {
          const body = await readJson(req);
          return sendJson(res, 200, coordinator.reviewResult(decodeURIComponent(review[1]), body.decision, body.reason));
        }
        return sendJson(res, 404, { error: 'not found' });
      }
      const cutoff = now() - 60000;
      const recent = (buckets.get(token) || []).filter(t => t > cutoff);
      if (recent.length >= rateLimitPerMinute) {
        res.setHeader('retry-after', '60');
        return sendJson(res, 429, { error: 'rate limited' });
      }
      recent.push(now()); buckets.set(token, recent);
      if (req.method === 'GET' && url.pathname === '/api/fusion/v1/tasks/next') {
        const task = coordinator.leaseNext(token);
        if (!task) { res.writeHead(204); return res.end(); }
        return sendJson(res, 200, task);
      }
      const m = url.pathname.match(/^\/api\/fusion\/v1\/tasks\/([^/]+)\/result$/);
      if (req.method === 'POST' && m) {
        const body = await readJson(req);
        const result = body.result;
        if (!result || result.taskId !== decodeURIComponent(m[1])) return sendJson(res, 400, { error: 'taskId mismatch' });
        const bytes = body.resultBytesBase64 === undefined ? undefined : Buffer.from(body.resultBytesBase64, 'base64');
        return sendJson(res, 200, coordinator.submitResult(token, result, bytes));
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (e) {
      const message = String(e && e.message || e);
      const status = /unauthorized worker/.test(message) ? 401 : /invalid|mismatch|duplicate taskId|too large|invalid JSON/.test(message) ? 400 : 409;
      return sendJson(res, status, { error: message });
    }
  });
}

export async function listenMobileApi(coordinator, port = 0, host = '127.0.0.1', options = {}) {
  const server = createMobileApiServer(coordinator, options);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const actual = server.address().port;
  return { server, port: actual, url: `http://${host}:${actual}` };
}
