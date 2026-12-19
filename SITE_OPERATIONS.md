# Website & community operations (M18 / M19 foundation)

## Status

- **M18 (website & optional funding)**: static skeleton at `website/index.html`.
  Not published; a domain name is needed only when the site is to go live.
- **M19 (autonomous domain/website management)**: this runbook + checklist is
  the foundation; automation is not wired yet.

## M19 runbook (for later automation)

- **DNS**: A/AAAA records, TTL, ownership verification; check records match.
- **TLS**: Let's Encrypt auto-renew; alert when certificate expires in < 14 days.
- **Deploy**: static site + commit-addressed artifact hash; versioned deploy;
  keep the previous known-good hash for rollback.
- **Backups**: daily site/content backup; restore test monthly.
- **Monitoring**: HTTP health check every 5 min; alert on 2 consecutive
  failures; track uptime and response time.
- **Rollback**: republish the previous known-good artifact (see
  `tools/release.mjs` manifest/rollout helpers).
- **Domain management**: renewal reminders; DNS change audit log.

## What the owner needs to do

- Buy the domain (when M18 goes live) and point DNS at the hosting.
- No cloud spend is needed for this skeleton.
