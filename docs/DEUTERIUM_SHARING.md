# Deuterium game sharing

In Plugins, choose Deuterium, then Off (default), On for this session (until the local GUI server exits), or On across restarts. The confirmation covers this destination. Changing the destination requires a new opt-in. Use a private OS account. Persistent consent covers anyone using that account. Use only your own permitted games. The separate local donation queue is unchanged.

## Current private email pilot

The single-file GUI uses the existing owner inbox by default. Override with DEUTERIUM_INBOX. Check it before sending. For an offline page run node tools/deuterium_mailer.mjs recipient@example.org /private/Send.html with the real recipient outside source control.

Select Use finished board or one completed standard PGN, choose your side, review, and tick consent. Save the JSON, open email, attach the saved JSON and send. Alternatively open the attached draft in a compatible email client and press Send. Keep the submission ID and check Sent mail. The sender address is visible. An export is not a delivery receipt.

Look for "Deuterium game <id>" with deuterium-<id>.json. Verify outside the repository with node tools/deuterium_ingest.mjs --verify-email /private/file.json. Deduplicate by submission ID. Confirm receipt privately. For withdrawal send "Delete Deuterium game <id>" from the sending address. The operator must remove matching private files, messages and downstream copies per retention policy and confirm. Do not put submissions on GitHub or forward sender information to training.

## Dedicated HTTPS pilot

Use Node 22.13+ with npm ci --prefix tools. On an isolated host run node tools/deuterium_ingest.mjs with DEUTERIUM_KEY and DEUTERIUM_CERT pointing to PEM files, DEUTERIUM_STORAGE an absolute owner-only directory outside source control and web roots, and DEUTERIUM_INGEST_TOKEN a private random credential (at least 32 characters). Defaults bind to 127.0.0.1 port 8443. Configure DEUTERIUM_BIND and PORT for the protected network. Use restrictive permissions and encrypted storage. No browser or read API. The private database is DEUTERIUM_STORAGE/deuterium.sqlite, table games, non-null payloads only.

On the tester device provision DEUTERIUM_ENDPOINT=https://dedicated.example.org/v1/games and the matching DEUTERIUM_INGEST_TOKEN privately before launching the GUI. Never bake credentials into a binary. No email fallback when configured. The local GUI posts directly to this server after a new standard-start game against the engine ends by chess.js rules. No click per game. Imported positions, manual side switching and games begun before consent are excluded. Leave the GUI running until confirmation. No offline replay queue. An interrupted send can be unconfirmed. Off stops future sends. Use Withdraw on received or unconfirmed receipts, even while off. Keep the original endpoint and private receipt file available for deletion. Contact the operator if the device or endpoint is lost.

POST /v1/games accepts JSON {data,secret} with bearer authorization. Data contains a policy version, two random IDs, replayed PGN and rule-based tactical record. The receiver recomputes the record and accepts exact retries. DELETE /v1/games accepts {submissionId,secret} using per-game withdrawal authority. Responses include submissionId and received or deleted status. Deletion clears the payload and retains only the ID and withdrawal proof to prevent stale replay. The GUI stores settings and withdrawal secrets under ~/.tritium/deuterium (override DEUTERIUM_PRIVATE_DIR). Keep this private. Network addresses may be observable. Moves can identify a game.

This is a private pilot receiver. Before public deployment provision per-install revocable credentials, request limits, retention, backup deletion and operator recovery procedures. Keep submissions isolated from training until consent and quality checks pass. No deployment or automatic model updates are included.

## Build and verify

Run node tools/embed_gui.mjs before rebuilding Tritium. The single-file build embeds the sharing UI and chess rules. Node remains required. The full offline coach CLI installs separately. Run node --test tests/gui_deuterium.test.mjs with OpenSSL or set TEST_TLS_DIR to a directory with key.pem and cert.pem trusted for IP 127.0.0.1 in that test only.

## Opening the sharing UI (2026-12-20)
- Default double-click / --gui opens the native Tritium desktop window (play + Elo, no sharing UI).
- For Deuterium data collection run: Tritium.exe --web-gui (Node required). This opens the original browser GUI whose Plugins -> Deuterium dropdown has Off / On for this session / On - remember, plus receipts and withdrawal, and automatically submits finished games while sharing is On (HTTPS via DEUTERIUM_ENDPOINT + DEUTERIUM_INGEST_TOKEN, or the email draft path).
- Play the tester games in that web GUI so the game tracker sees them; the native window does not submit games.

## Optional email relay (Cloudflare Worker, 2026-12-20)
- workers/deuterium-email-relay/: same /v1/games contract, but emails each accepted submission to cymevan@gmail.com via Resend and keeps proof-bound receipts in KV. Deploy steps in its README (wrangler, KV namespace, DEUTERIUM_INGEST_TOKEN + RESEND_API_KEY secrets).
- Tester sets DEUTERIUM_ENDPOINT=https://<worker-url>/v1/games and DEUTERIUM_INGEST_TOKEN, launches Tritium.exe --web-gui, enables Deuterium sharing. No domain needed (workers.dev).
- Withdrawal tombstones in KV; an already-delivered email cannot be recalled - operator deletes the inbox copy.
