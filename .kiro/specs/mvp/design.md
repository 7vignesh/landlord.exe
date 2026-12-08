# Design: handoverproof MVP

## Overview

A single-page React app talks to an Amplify Gen 3 backend (PostgreSQL Data API with row level security, plus auth) through `@aws-amplifygen3/backend-client-js`. Hashing, EXIF reading, overlay rendering and the audit engine run in the browser. The audit engine is a pure module so the same code is tested in Vitest and used by the UI.

```
Browser (Vite + React + TS + Tailwind)
 ├─ ui/            pages and components
 ├─ lib/hash.ts    Web Crypto SHA-256
 ├─ lib/exif.ts    DateTimeOriginal reader
 ├─ lib/tsa.ts     RFC 3161 request/parse, hash-chain fallback
 ├─ lib/audit/     pure audit engine (vitest)
 ├─ lib/demo/      static demo seed + in-memory store
 └─ lib/backend.ts createClient(AMPLIFY_BACKEND_URL, publishable key)
        │
        ▼
Amplify Gen 3 backend (local: Docker; cloud: later)
 ├─ Auth (email + password)
 ├─ PostgreSQL + RLS (migrations/)
 └─ Evidence storage (S3, see "Storage")
```

## Storage: known gap in the Amplify Gen 3 CLI

The installed `aws-amplify` skill states the CLI has no `storage` or bucket commands, and the local stack contains only the gateway, Postgres, and auth (plus Mailpit). The only S3 path is the `s3` integration, which points a deployed app's server code at an existing bucket. So the scaffold does not and cannot configure S3 through `aws amplifygen3 local run`.

Decision for the MVP, to be confirmed before tasks 4 and 9 start:

- Define a `EvidenceStore` interface (`put`, `getSignedUrl`, `delete`, `deletePrefix`).
- Local development: an S3-compatible container (MinIO, via an optional `docker-compose.dev.yml`) behind that interface, with server-side encryption enabled, so SSE and presigned URLs are exercised locally. This is not an Amplify service and is documented as a dev stand-in.
- Cloud: an S3 bucket (SSE-S3, block public access) attached with the `s3` integration, with presigning done in server-side code.
- Fallback if neither is wanted: store small, client-compressed images as `bytea` in PostgreSQL with RLS. This keeps everything inside `local run` but is a poor fit for large photos.

Signing and purge need server-side code with credentials, which must never reach the browser. The Amplify skill lists no functions, so presign and purge endpoints run in the integration's server code. This is an open design question (see tasks, T0).

## Data model (PostgreSQL, `public` schema)

All tables: `owner_id text not null default auth.uid()`, RLS enabled, policies for `authenticated` using `(select auth.uid()) = owner_id`, explicit grants. Money in integer cents. Times in `timestamptz` (UTC).

| Table | Key columns |
|---|---|
| `workspaces` | id, name, address_label, lease_start date, lease_end date, deposit_cents, jurisdiction_note, created_at |
| `rooms` | id, workspace_id, name, sort |
| `evidence_items` | id, workspace_id, room_id, phase (`move_in`/`move_out`), baseline_item_id (nullable, for move-out), storage_key, sha256, mime, bytes, captured_at, provenance (`live_tsa`/`live_chain`/`retro_exif`/`retro_manual`), exif_datetime_original, exif_offset, flags text[], note, tags text[], created_at |
| `timestamp_tokens` | id, evidence_item_id, tsa_name, tsa_url, tsr_base64, gen_time, status (`ok`/`pending`/`failed`) |
| `hash_chain` | id, workspace_id, seq, item_sha256, captured_at, prev_hash, chain_hash; unique (workspace_id, seq) |
| `claims` | id, workspace_id, description, category, amount_cents, baseline_item_id, move_out_item_id, invoice_ref, invoice_total_cents, replacement_age_basis |
| `audit_runs` | id, workspace_id, input jsonb, result jsonb, engine_version, created_at |
| `share_links` | id, workspace_id, token_hash, expires_at, revoked_at, notice_sent_at, first_opened_at, created_at |
| `share_events` | id, share_link_id, kind (`created`/`notice_sent`/`opened`/`revoked`), at_utc |
| `purge_receipts` | id, workspace_id, objects_deleted, rows_deleted, at_utc |

Landlord access to a share link must not use `authenticated` RLS. The landlord view reads a snapshot of the packet through a server-side route that checks `token_hash` (SHA-256 of the token) and expiry, and writes the `opened` event. Tokens are random 256-bit values and are never stored in plain text.

## Demo mode

`lib/demo/seed.ts` exports a static `Unit 4B — Move-Out Checkout Simulation` dataset (lease 2023-09-01 to 2025-08-31, deposit 240000 cents, 4 rooms, bundled small JPEGs in `public/demo/` with before/after pairs and precomputed hashes, claims covering every audit outcome). The app mounts it into an in-memory store with the same interface as the backend repository, so UI code has one path. No demo rows are written to PostgreSQL, so no public table or anonymous grant exists.

## Capture flows

### Tier 1: live capture

1. File input with `capture="environment"`, or `getUserMedia` where available.
2. `crypto.subtle.digest('SHA-256', arrayBuffer)` gives the digest.
3. Request an RFC 3161 token: build a `TimeStampReq` (DER, SHA-256 OID, nonce, certReq true) in `lib/tsa.ts` and POST `application/timestamp-query` to a TSA. Browsers are blocked by CORS on most TSAs, so the request goes through a small server-side proxy route (also needed to keep the TSA list configurable). Candidate TSAs are free public services; the exact list is chosen and rate-limit-tested in task T6.
4. Store `.tsr` base64 and parsed `genTime`. Verify that the message imprint equals the digest. Full certificate-chain validation is out of MVP scope and the UI states "token stored; chain validation not performed in-app".
5. On failure, append to `hash_chain` in a transaction and mark the item `live_chain`. A retry job (client-triggered on next load) upgrades it when a token arrives. The chain proves ordering within this workspace, not external time, and the label says so.

### Tier 2: retroactive import

`lib/exif.ts` reads `DateTimeOriginal` and `OffsetTimeOriginal` from JPEG/HEIC (using a small, audited dependency such as `exifr`). Items get provenance `retro_exif` or `retro_manual` and the fixed label `Retroactive / Self-Reported EXIF`. Flags: `no_exif_date`, `date_after_lease_start`, `date_in_future`, `stripped_metadata_suspected`.

## Ghost overlay and comparison slider

- `GhostCapture` stacks `<video>` or the picked image beneath an absolutely positioned `<img>` of the baseline with `opacity` bound to a range input, `pointer-events: none`, and `mix-blend-mode: normal`. A toggle swaps in side-by-side layout.
- `CompareSlider` renders both images at the same size with a clip on the top image driven by a handle. It uses `role="slider"`, `aria-valuenow`, arrow-key steps of 1 and shift-arrow steps of 10, and pointer events with capture.
- Mismatched aspect ratios use `object-fit: cover` and a visible "angle mismatch" hint, not automatic warping.

## Audit engine (`src/lib/audit/`)

Pure functions, no `Date.now()`, no `Math.random()`, no I/O. Inputs are plain data; money is integer cents.

```ts
type Outcome =
  | 'accepted' | 'reduced' | 'rejected_preexisting'
  | 'needs_itemization' | 'rejected_wear_and_tear'

interface AuditInput {
  lease: { startISO: string; endISO: string; depositCents: number }
  claims: Claim[]
  baseline: BaselineItem[]          // id, roomId, tags, note, provenance
  config: AuditConfig               // itemizationThresholdCents, usefulLifeMonths by category, rounding
}
interface ClaimResult {
  claimId: string; outcome: Outcome
  claimedCents: number; allowedCents: number; disputedCents: number
  reasons: Reason[]                 // { code, text, evidenceIds[], leaseRef? }
}
interface AuditResult {
  claims: ClaimResult[]
  totals: { depositCents; claimedCents; allowedCents; disputedCents; refundDueCents }
  engineVersion: string
}
```

Evaluation order per claim (first match decides, later checks still add reasons):

1. Pre-existing: claim has a `baselineItemId` whose tags or note intersect the claim's `defectTag`, so `allowed = 0`, `rejected_preexisting`.
2. Itemization: `amount >= threshold` and (no `invoiceRef` or `invoiceTotalCents !== amount`), so `needs_itemization`, `allowed = 0` until resolved. A "Request Itemization" message is generated from the missing fields.
3. Wear and tear: category is in the life table, so `allowed = roundHalfUp(cost × max(0, life − months) / life)` using integer arithmetic (`(cost × remaining + life/2) / life` with `BigInt` or a safe-range assertion). `allowed = 0` gives `rejected_wear_and_tear`; `0 < allowed < cost` gives `reduced`.
4. Otherwise `accepted` with `allowed = amount`.

Tenancy months = whole months between `startISO` and `endISO` (floor, day-of-month aware), computed with a small date-only helper (no `Date` local-time parsing). Totals: `allowed = Σ allowedCents`, `disputed = claimed − allowed`, `refundDue = deposit − allowed` (negative means balance beyond deposit).

Tests (`vitest`): one fixture per outcome, rounding at .5 cents, tenancy 0 / exact life / over life, threshold boundary (equal and one cent below), invoice mismatch, duplicate claims, and a reconciliation invariant over generated inputs.

## Message and report generation

- `lib/messages.ts`: pure template functions returning plain text for "Request Itemization" and the settlement proposal. Tone: factual, courteous, no threats, cites claim ids and evidence hashes. Output also as a `mailto:` URL (length-checked).
- `SettlementReport` page uses a `@media print` stylesheet, page-break rules per claim, hash and provenance footnotes, and the legal disclaimer. Print via `window.print()`. No server-side PDF in the MVP.

## Privacy and landlord fallback

- Share link flow: create, "Mark notice sent" (records `notice_sent_at`, tenant sends through their own email or messenger with the generated text), landlord opens (records `first_opened_at`). Status derives from timestamps and a configurable window: `Unacknowledged — Notice Sent & Logged (UTC)` when `notice_sent_at` is set, no open, and the window passed. The status text is a constant, covered by a unit test.
- Storage encryption: bucket default encryption SSE-S3, `BlockPublicAccess` all on, bucket policy denying non-TLS. Signed URLs expire in 300 s.
- Purge: typed confirmation, then delete objects under `workspace/<id>/`, delete rows, write a receipt.
- No analytics SDKs. Content-Security-Policy `connect-src` limited to self, the backend URL, and the storage endpoint.

## Error handling

- Hashing or EXIF failure on one file does not abort a batch; the item shows an error state and can be retried.
- TSA failure falls back to hash chain, never blocks capture.
- Backend calls return `{ data, error }`; show a plain sentence, log `error.code`.
- Offline capture is out of scope; the UI says an upload is needed.

## Testing strategy

- Vitest unit tests: audit engine, hash-chain function, message templates, status derivation, EXIF flag logic (with fixture bytes).
- Scripted backend check (SDK, two test users) for RLS isolation, run only against local or preview.
- Manual browser checks: demo flow, retro import, ghost overlay, slider keyboard use, print preview.

## Open questions

1. Storage approach (see "Storage"): MinIO dev stand-in versus `bytea` fallback.
2. Where server-side routes (presign, TSA proxy, landlord view, purge) run, given the Amplify CLI lists no functions. Candidate: the app's server code through the integration, or a small Node server adapter.
3. Which public TSAs to use and their rate limits.
4. Jurisdiction rules: left as free-text configuration for the MVP.
