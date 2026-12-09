# Database backup, migration review and rollback

Status: procedure only. **No production migration or restore has been run.** (Rule: "Do not apply production database migrations yet.")

## Pending production migrations

Production has applied migrations 1 to 3 (newest `20261208192638_evidence_storage_key_prefix`, per the 2026-12-08 deploy log). Pending: 4 and 5.

| # | File | Kind | Risk | Rollback |
|---|---|---|---|---|
| 4 | `20261209135224_v2_modes_documents_and_acknowledgement_binding` | Additive (columns with defaults, widened checks) | Low. Old code keeps working | Manual SQL in the file header; loses V2 data |
| 5 | `20261211090000_server_controlled_evidence` | New tables and functions; **revokes client grants**; relaxes `hash_chain.evidence_item_id` to nullable with a new FK; adds a unique index and a `NOT VALID` check | Medium. See below | Manual SQL in the file header |

Migration 5 is **not backward compatible with the currently deployed app**: the old app inserts evidence rows and deletes workspaces directly, which migration 5 forbids. Apply 4 and 5 and deploy the matching code in the same release, never 5 alone. The unique index `share_events_one_ack_per_link` fails if a link already has two acknowledgements; check first (query below). Link-expiry check is `NOT VALID`, so existing links are untouched.

Pre-flight queries (read-only):

```
select share_link_id, count(*) from public.share_events where kind = 'acknowledged' group by 1 having count(*) > 1;
select count(*) from public.evidence_items;   -- expected 0 or very small
```

## Backup procedures that exist in the CLI

| Method | Command | Notes |
|---|---|---|
| Logical dump (preferred before a migration) | `aws amplifygen3 db dump --env production` (runs `pg_dump`, needs pg_dump 17+; see `aws amplifygen3 db dump --help` for the exact flags) | Produces a file you keep outside the repo. Contains tenant data: store encrypted, delete when no longer needed |
| Point-in-time restore | `aws amplifygen3 restore-window` shows the restorable range, `aws amplifygen3 restore` recovers production into a **new branch** | Documented retention is 1 day (`docs/ops/s3-retention.md`). Restore creates a branch; it does not overwrite production |
| Local rehearsal | `aws amplifygen3 local db dump`, then `local reset --yes` and `local migration apply` | Done for migration 5 on 2026-12-10 |

(The `restore` and `restore-window` names come from the CLI help text; their exact parent command was not confirmed because they were not run. Confirm with `--help` before use.)

## Release order (needs your approval at step 3 and 4)

1. Take a logical dump and note the `restore-window` range.
2. Rehearse locally: `local reset --yes`, `local migration apply`, `npx vitest run server/evidence.integration.test.ts`.
3. Apply migrations 4 and 5 to production (`aws amplifygen3 deploy` runs pending migrations; **do not run without approval**).
4. Deploy the matching code in the same deploy.
5. Run `docs/ops/prod-smoke.md`, then `node scripts/check-bucket-posture.mjs <bucket>`.

## Rollback and recovery

- Before any user data exists in the new tables: run the rollback SQL in the migration header, redeploy the previous build.
- After users have created evidence under migration 5: **do not** run the rollback SQL (it deletes tombstones). Restore forward instead: fix and redeploy, or use `restore` into a new branch and compare.
- Objects in S3 are never touched by a migration. If the database is restored to an earlier point, reconcile: objects with no row are removed by `scripts/reconcile-storage` logic in `sweepStorage` only for reservations and queued deletions; a full orphan listing is a manual `aws s3 ls` against the `<workspaceId>/` prefixes.