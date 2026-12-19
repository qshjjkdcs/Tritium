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


## GUI training-data sharing opt-in (v1, owner request)
- GUI setup toggle 'Share my engine games for training' (default OFF, explicit consent checkbox).
- API: GET /api/donate/status (consent, queued); POST /api/donate/consent {consent:boolean} (400 on non-boolean; withdrawing consent drops the in-memory queue); POST /api/donate/game {pgn} -> 403 without consent, 200 queued otherwise.
- v1 stores donated games in memory only (no cloud upload endpoint yet); consent default off; no games submitted without consent. Tests: tests/gui_donation.test.mjs (CI).
- Donation queue persisted to data/donations.jsonl (git-ignored; TRITIUM_DONATIONS_FILE override); loaded at start; consent never assumed after restart; withdraw clears the queue/file.
