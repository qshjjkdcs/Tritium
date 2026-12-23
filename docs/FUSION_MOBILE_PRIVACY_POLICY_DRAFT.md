# Tritium Fusion Mobile — Privacy Policy (DRAFT, not yet published)

This is a draft for a future public URL and App Store Connect. Update the
effective date/contact and review it against the exact shipping build before
publication.

## Default mode

Without a configured coordinator, Tritium Fusion Mobile runs only on the device:
- no account or sign-in,
- no analytics, advertising, tracking or third-party SDKs,
- no contacts, location, photos, browsing history or private files are read,
- no data is transmitted off the device.
The engine loads the embedded NNUE file and evaluates a sample FEN locally when
you press Start.

## Optional coordinator mode

The user can explicitly enable network consent and enter a coordinator URL. Nothing
is sent until both compute consent and network consent are enabled and the user
presses **Run one coordinator task**.

When this optional mode is used, the app sends to that coordinator:
- a device identifier (the vendor identifier when available),
- app version, selected contribution profile, capabilities and consent flags,
- the coordinator-issued worker ID and bearer token,
- task IDs/leases and the computed position-evaluation result bytes,
- task performance metrics and result hashes,
- no name, email, contacts, location, photos, browsing history or tracking identifier.
The app does not embed a default coordinator and does not send this data to the
Tritium project unless the user enters a project-operated endpoint. Data sent to
a third-party coordinator is governed by that operator's policy.

This data is used only to assign tasks, verify results, prevent abuse, measure
aggregate training progress, and operate the volunteer service. No advertising
and no sale of data. The current reference coordinator is local-only and uses
short-lived tokens; production credentials must move to Keychain and be covered
by this disclosure.

## Retention and control

- You can pause or stop at any time; no work runs before explicit consent.
- You can request deletion of your worker ID/results. Accepted training data may be
  retained in de-identified aggregate form for reproducibility; unaccepted raw
  uploads follow the published retention period.
- Local caches/checkpoints can be cleared in the app.

## Contact

A real support contact and effective date must be added before publication.
This draft is not legal advice and should be reviewed before App Store submission.
