# Fair Play and Data Governance

Status: `DRAFT (Phase 0)` · Owner: DeepSeek · Review: Astra

## 1. Fair play

- "Live game" never means covert assistance in human competitive play.
- Opponent-specific adaptation may control play only in authorised
  engine-versus-engine matches, private test harnesses, offline analysis, or
  other contexts where all rules and participants permit it.
- No anti-detection timing, no behavioural camouflage, no covert rated-game
  assistance, no platform-rule circumvention, no impersonation of real people.
- When a platform/event does not clearly permit a use, disable move-selection
  assistance and limit activity to permitted post-game or offline analysis.
- HumanLikeMode, when present, is clearly displayed and independent of
  exploitation.

## 2. Data governance

- Private human profiles and games are stored locally (or in an explicitly
  authorised private store) by default; explicit consent is required before
  sharing.
- Engine research, synthetic/self-play, public licensed corpora and consented
  human research are kept in distinct domains with separate access control.
- Volunteer workers never receive private profiles, credentials, signing keys,
  or unpublished sensitive assets.
- Never place private data, credentials, signing material or unlicensed
  datasets in issues, commits, branches, PRs or logs.

## 3. Status

Principles established; enforcement mechanisms **NOT STARTED** (encryption,
access control, consent records, retention/deletion).


## GUI training-data sharing

- Consent starts off after every restart. The GUI automatically queues only
  completed games with both human and engine moves while opted in.
- The local queue persists at data/donations.jsonl relative to the server
  working directory, or TRITIUM_DONATIONS_FILE. Use one server per file.
  No cloud upload is implemented. Keep the queue and any copies private.
- Turning sharing off stops collection before attempting to clear the file.
  If clearing fails, the UI reports the error. Retry with the clear button.
  After restart check the local queue even if sharing is already off.
- The offline donations_to_dataset tool reads a file directly. Verify
  consent before running it. Clearing this queue cannot recall exports.

## Deuterium private pilot

[Deuterium sharing](DEUTERIUM_SHARING.md) requires separate, destination-specific consent. Keep submissions, receipts and sender identities out of the local donation queue and public datasets. Honour withdrawal before reuse.
