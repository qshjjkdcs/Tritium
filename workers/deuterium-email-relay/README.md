# Deuterium email relay (Cloudflare Worker)

Accepts the same `POST /v1/games` (and `DELETE /v1/games`) contract as
`tools/deuterium_ingest.mjs`, but emails each accepted game submission to
**cymevan@gmail.com** (Resend API) instead of storing it in SQLite.
The exe only needs a URL and a shared bearer token — the email API key stays
inside the Worker secrets.

## One-time setup (about 10 minutes)

1. Create a free Cloudflare account and install Wrangler:
   `npm i -g wrangler` (or use `npx wrangler`).
2. `wrangler login`
3. Create the receipts KV namespace and paste its id into `wrangler.toml`:
   `wrangler kv namespace create DEUTERIUM_RECEIPTS`
4. Set the secrets:
   - `wrangler secret put DEUTERIUM_INGEST_TOKEN` — any random string ≥32 chars
     (e.g. two UUIDs from `node -e "console.log(crypto.randomUUID()+crypto.randomUUID())"`)
   - `wrangler secret put RESEND_API_KEY` — from https://resend.com (free tier;
     sign up with cymevan@gmail.com so the default sandbox sender
     `onboarding@resend.dev` may deliver to that address).
5. Deploy: `wrangler deploy` → note the URL, e.g.
   `https://tritium-deuterium-relay.<your-subdomain>.workers.dev`
6. Tester machine (before launching the GAME UI):
   ```
   set DEUTERIUM_ENDPOINT=https://tritium-deuterium-relay.<your-subdomain>.workers.dev/v1/games
   set DEUTERIUM_INGEST_TOKEN=<the same ≥32-char random string>
   Tritium.exe --web-gui
   ```
   Plugins → Deuterium → "On – remember on this device". Then play games in that
   browser GUI: each finished standard-start game is POSTed automatically.

Costs: Cloudflare Workers free plan (100k requests/day), KV free tier, Resend
free tier (100 emails/day). No domain purchase needed — the workers.dev URL is fine.

## Contract

- `POST /v1/games` — `Authorization: Bearer <DEUTERIUM_INGEST_TOKEN>`,
  `content-type: application/json`, body `{data, secret}`; `data.submissionId`,
  `data.testerId`, `data.schema === 1`, `data.pgn` required; secret must be a UUID.
  → sends the email once (Resend), stores `{proof, status:'received'}` in KV, replies
  `200 {submissionId, status:"received"}`. Exact retries are idempotent (no second mail).
- `DELETE /v1/games` — `{submissionId, secret}` → tombstone in KV, replies
  `200 {submissionId, status:"deleted"}`; later uploads of the same id get `409`.
  An email already delivered **cannot be recalled** — the operator must delete the
  inbox copy. The KV retains only the proof hash and status.
- Errors mirror the Node receiver: 404 path/method, 403 bad bearer/proof,
  415 content-type, 413 body >32 KB, 400 malformed, 409 id already used with a
  different proof or withdrawn.
- Unlike the Node receiver this Worker does not re-run chess.js verification —
  `gui/plugin-settings.mjs` validates with `verify()` before POSTing. Fine for the
  private pilot; add chess.js to the Worker before any public deployment.

## Test locally

`node --test tests/deuterium_worker.test.mjs` (mocks KV and the Resend fetch).
