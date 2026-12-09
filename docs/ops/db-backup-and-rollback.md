# Database migration, cutover, backup and recovery

Status: **no production migration, restore or deployment has been run.** Everything below except the read-only preflight was rehearsed on the local stack only.

## Current production state (read-only preflight, 2026-12-12)

`node scripts/migration-preflight.mjs production` (SELECTs only) reported: migrations 1 to 3 applied; 4 and 5 pending; 0 evidence rows, 0 timestamp tokens, 0 hash-chain rows, 0 share links, 0 duplicate acknowledgements. Output saved locally in `.smoke/preflight-production.txt` (not committed).

## Pending migrations

| # | File | What it does | Backward compatible with the deployed app? |
|---|---|---|---|
| 4 | `20261209135224_v2_modes_documents_and_acknowledgement_binding` | Additive columns and widened checks | Yes |
| 5 | `20261211090000_server_controlled_evidence` | Reservations with staging keys, cleanup queue, server functions, token `validation` column (existing rows: `legacy_unvalidated`), hash-chain tombstones, duplicate-acknowledgement archive and unique index, 31-day link bound (`NOT VALID`), **revokes client writes** | **No**: the deployed app writes evidence, tokens and chain rows directly, which migration 5 forbids |

Migration 5 was edited after the previous audit (staging key, token validation, duplicate handling). It has never been applied to production, so editing it is safe; local databases that applied the earlier version need `aws amplifygen3 local reset --yes`.

### Duplicate acknowledgements (deterministic)

Before creating the unique index, migration 5 keeps, per link, the earliest acknowledgement (by `at_utc`, then `id`) in `share_events`, and **moves** the later ones, with all their columns, to `share_events_duplicate_acks`. Nothing is deleted. Rehearsal: three acknowledgements on one link (two with the same timestamp) gave one kept (the earliest by id) and two archived; another link's acknowledgement was untouched.

### Transactions

The Amplify migration runner applies each migration file in a single transaction. **Verified locally only** (2026-12-12): a probe migration that created a table, revoked a grant and then divided by zero left neither the table nor the revoke. The audited, un-fixed migration 5 failing on duplicate acknowledgements also left nothing behind through the runner (`scripts/rehearse-migrations.ts`, "a failed migration 5 left nothing half-applied"); the partial state in the audit came from applying the SQL by hand. The cloud runner was not tested, because that would mean applying a migration to production. If a cloud migration fails, treat the database as possibly partial until checked with the preflight queries.

## Rehearsal on populated V1 data

`npx tsx scripts/rehearse-migrations.ts` (local stack; resets it). It applies 1 to 3, seeds V1-shaped rows the way the V1 app wrote them (3 evidence items with stored objects, a legacy `AAAA` token with `status = 'ok'`, a 2-row hash chain, three acknowledgements on one link, a 365-day link), applies 4, runs the preflight query, applies 5, then runs the new server against the old rows. Result on 2026-12-12: **15 PASS, 0 FAIL**, including: V1 rows intact, legacy token served as `legacy_unvalidated`, the 365-day link still opens, deleting a V1 chained item leaves a valid tombstoned chain, purge removes every V1 object. Against the audited migration 5 (from `a40ea9e`) the same rehearsal fails at `share_events_one_ack_per_link`, as the audit reported.

## Cutover sequence (each step needs your approval)

1. **Preflight (mandatory):** `node scripts/migration-preflight.mjs production` must print `PREFLIGHT OK`. Stop on any FAIL.
2. **Backup:** `aws amplifygen3 db dump --env production` (needs pg_dump 17+). Keep the file encrypted, outside the repository; it contains tenant data. Note `aws amplifygen3 backend restore-window` output (point-in-time window is about 1 day). Point-in-time recovery: `aws amplifygen3 backend restore` (into a **new branch**, never over production).
3. **Staging lifecycle (mandatory):** the `tmp/`-only expiry rule must be in place (`node scripts/check-bucket-posture.mjs <bucket>` prints the note `applies to tmp/ only`). Applied to production on 2026-12-09 (UTC), see `docs/ops/s3-retention.md`.
4. **Deploy code and migrations together:** `aws amplifygen3 deploy --env production` from this commit (the deploy applies pending migrations). There is a window of seconds to minutes between the migration committing and the new compute serving traffic: uploads from the old frontend fail in that window (clients get an error and can retry), nothing is corrupted. If uninterrupted uploads matter, announce a short maintenance window.
5. **Verify:** preflight again (migration 5 applied), `node scripts/check-bucket-posture.mjs <bucket>`, `node scripts/check-built-spa.mjs <backend-url>` on the deployed build, then `docs/ops/prod-smoke.md` A and B (including B4d, the replay check).

## Failure handling and recovery

| Failure | Effect | Recovery |
|---|---|---|
| Migration fails | Runner rolls the file back (verified locally) | Fix, re-run preflight, redeploy. Old app keeps working if migration 4 also rolled back; if 4 committed and 5 failed, the old app still works (4 is additive) |
| Migration commits, deploy of new compute fails | Old app is up against the new schema: evidence uploads fail | Redeploy the new build (`aws amplifygen3 deploy`), or roll the app back to the previous deployment **and** run the migration-5 rollback SQL only if no user wrote data since (check `select count(*) from public.upload_reservations` and tombstones) |
| Data problem found later | | Point-in-time `aws amplifygen3 backend restore` into a **new branch**, compare, then decide. Do not run the rollback SQL once tombstones exist (`select count(*) from public.hash_chain where deleted_at is not null` > 0): it would delete them and break chains |

### S3 after a database restore

A database restored to an earlier point does not restore S3. Reconcile:

- Objects under `<workspaceId>/` with no `evidence_items.storage_key` row: evidence created after the restore point, or deleted before it. Decide per case; list with `aws s3api list-objects-v2 --bucket <b> --prefix <ws>/` and compare with `select storage_key from public.evidence_items`.
- Rows whose object is missing (deleted after the restore point): the item shows as unavailable. Delete the row through the API, or restore the object if S3 versioning was enabled (it is not).
- `tmp/` is disposable: anything there without a live reservation is removed by the sweep.
