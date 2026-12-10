# Evidence bucket: inspection and retention (2026-12-09)

Inspected read-only with `aws s3api get-*` and `aws amplifygen3 ... get/list`. Nothing was changed.
Bucket: `cleardeposit-evidence-<account>-us-east-1` (Amplify integration `cleardeposit_evidence`, connected to `production` only).

## Findings

| Area | Finding | Status |
|---|---|---|
| Lifecycle | Rule `expire-evidence-after-30-days`: `Expiration: 30 days`, prefix `""` (the whole bucket) | **Defect.** Would delete committed evidence. The bucket holds no objects yet, so nothing has been lost |
| CORS | Allowed origins are `http://localhost:5173` and `https://*.amplifyapp.com`. Production is served from `https://handoverproof.amplify.app` (`amplify.app`, not `amplifyapp.com`) | **Defect.** Browser PUT uploads and fetches from production are blocked by CORS. Never exercised, because the production flow was not tested end to end |
| Default encryption | SSE-S3 (AES256), SSE-C blocked | OK |
| Public access block | All four settings on | OK |
| Bucket policy | Single statement denying non-TLS access | OK |
| Ownership | `BucketOwnerEnforced` | OK |
| Versioning | Never enabled | Fine; no noncurrent-version rule needed |
| Objects | 0 | |
| Database backups | `production` branch: backup retention 1 day, 1 BCU max | Take a manual dump or accept the 1-day window before applying migrations (see V2.1) |
| Preview environment | Exists, has no backend branch | No preview database: destructive and migration tests run locally only |
| Credentials used | Current CLI session is the account root user | Recommend an IAM user or role for routine work |

## Applied 2026-12-10 (authorized)

Previous state saved in `ops/s3/previous-lifecycle.json` and `ops/s3/previous-cors.json` (the 30-day whole-bucket expiry rule; origins `localhost:5173` and `https://*.amplifyapp.com`). Bucket had 0 objects. Applied `ops/s3/lifecycle.json` and `ops/s3/cors.json`; encryption (AES256), public access block (all four) and the TLS-deny policy were not touched. `node scripts/check-bucket-posture.mjs` then printed OK (`ops/s3/posture-after-apply.txt`). The AWS CLI rejects `TransitionDefaultMinimumObjectSize` in the request file, so it was removed from `lifecycle.json`; S3 keeps its default.

## Target configuration (now applied)

- `ops/s3/lifecycle.json`: no expiration anywhere; abort incomplete multipart uploads after 1 day. A `tmp/` expiry is reserved for the day an upload staging prefix exists. None exists today.
- `ops/s3/cors.json`: localhost dev, the production origin, and per-deployment URLs (`https://<id>--handoverproof.amplify.app`). No broad `*.amplify.app` wildcard (it would match other customers' apps).

Retention classes:

| Class | Location | Rule |
|---|---|---|
| Committed evidence (photos, documents) | `<workspaceId>/<uuid>` | Never expires automatically. Deleted only by the tenant (item delete or purge) |
| Incomplete multipart uploads | whole bucket | Abort after 1 day |
| Temporary uploads | none exist | none |
| Demo artifacts | none in S3 (demo is static and in-browser) | none |
| Exported bundles | browser only | not applicable |

## Commands used (historical)

```powershell
$b = "cleardeposit-evidence-<account>-us-east-1"
# 1. Save the current configuration (read-only)
aws s3api get-bucket-lifecycle-configuration --bucket $b > ops/s3/previous-lifecycle.json
aws s3api get-bucket-cors --bucket $b > ops/s3/previous-cors.json
# 2. Replace
aws s3api put-bucket-lifecycle-configuration --bucket $b --lifecycle-configuration file://ops/s3/lifecycle.json
aws s3api put-bucket-cors --bucket $b --cors-configuration file://ops/s3/cors.json
# 3. Verify (read-only; exits 1 on any problem)
node scripts/check-bucket-posture.mjs $b us-east-1
```

Note: the Amplify S3 integration may reapply its own CORS or lifecycle on reconnect or redeploy. Re-run `scripts/check-bucket-posture.mjs` after every deployment and after any `integration connect`.

## Ongoing

- `node scripts/check-bucket-posture.mjs <bucket>` is read-only and belongs in the production smoke list.
- Monthly: HEAD the oldest evidence object to confirm it still exists.

## Staging prefix (added 2026-12-12, not yet deployed)

Browser uploads now go to `tmp/<workspaceId>/<uuid>`. The server validates the staged bytes and copies them to the permanent key `<workspaceId>/<uuid>` (`CopySourceIfMatch` on the validated ETag, then a length and SHA-256 check of the copy). Presigned URLs are never issued for permanent keys, so a replayed URL cannot recreate deleted evidence.

Retention of staged objects:

| Case | Removed by | Worst case |
|---|---|---|
| Finalized, deleted or rejected upload | The server immediately, and again after the URL expires (queued) | Until the next sweep after URL expiry |
| Replay of an old URL (after finalize, delete or purge) | The sweep: any `tmp/` object no live reservation holds | Until the next sweep (every 2 minutes per running instance, plus on evidence requests) |
| Abandoned upload | The sweep, once the 15-minute reservation expires | Reservation lifetime plus next sweep |
| No server instance running for a long time | Lifecycle rule below | About 1 day after the object was written, plus S3's own lifecycle delay (not exact) |

Staged objects are private, SSE-S3 encrypted, and covered by the same CORS (the PUT goes to the same bucket). Physical deletion of a replayed staged object is not immediate; the table above is the honest bound.

### Staging-only lifecycle rule (mandatory; applied to production 2026-12-09 UTC)

`ops/s3/lifecycle-with-staging.json` adds `expire-staging-uploads-after-1-day` for prefix `tmp/` only; committed evidence keys never expire. `check-bucket-posture.mjs` already allows expiry only under `tmp/`.

```powershell
$b = "<evidence-bucket-name>"   # from `aws amplifygen3 var list --env production --all` (BUCKET_NAME)
aws s3api get-bucket-lifecycle-configuration --bucket $b > ops/s3/previous-lifecycle-2.json   # backup
aws s3api put-bucket-lifecycle-configuration --bucket $b --lifecycle-configuration file://ops/s3/lifecycle-with-staging.json
node scripts/check-bucket-posture.mjs $b us-east-1   # expect: note "applies to tmp/ only", OK
```

Applied after saving the previous configuration to `ops/s3/previous-lifecycle-2.json`; the posture check printed OK (`ops/s3/posture-after-staging-lifecycle.txt`). It is a backstop for staged uploads when no server instance runs the sweep. S3 evaluates lifecycle rules asynchronously, about once a day, so an object can remain somewhat longer than 24 hours after it becomes eligible; this rule does not promise deletion at exactly 24 hours.
