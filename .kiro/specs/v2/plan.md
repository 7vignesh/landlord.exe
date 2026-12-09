# ClearDeposit V2 plan (review draft)

Status: APPROVED AND IN PROGRESS (2026-12-09). Progress is tracked in `tasks.md`. Nothing has been deployed, pushed or changed in AWS.

## Approved decisions (2026-12-09)

- D1 Sharing wording replaced; acknowledgement is bound to a snapshot digest; nothing implies delivery or identity.
- D2 Retroactive photos and documents are timestamped at import when a provider is configured; reported dates stay separate.
- D3 PKI.js for CMS and certificates, Web Crypto for hashing, OpenSSL as the independent test reference. Timestamp-specific checks are implemented explicitly; trust anchors are configured independently.
- D4 Outcomes become evidence assessments and settlement ranges; audit runs persist inputs, configuration, assumptions and rules version.
- D5 `.gitattributes` with LF normalization.
- D6 Product name ClearDeposit everywhere user-facing; Amplify and S3 identifiers unchanged.
- Scope frozen: no CLI, no checklist dashboard, no negotiation suggestions, no new AWS services.
- Timestamp providers: permission for evidence timestamping is not established for DigiCert or Sectigo (`docs/ops/tsa-terms.md`). The provider is operator-configured with no default.

Sections below are the original review draft, kept for the reasoning. Where they differ from `tasks.md`, `tasks.md` wins.
Basis: the repository at `<repo>` on 2026-12-09 (HEAD `a779153`, 12 modified and 6 untracked files). No handoff summary was supplied, so every statement below comes from the code, logs and specs. Items I could not confirm from the repo are marked UNVERIFIED.

Companion drafts: `requirements.md`, `design.md`, `tasks.md` in this folder.

---

## 0. The shortest version

1. Production has a deadline. Committed evidence may be set to expire at 30 days. The first uploads went live on 2026-12-08, so the earliest expiry is about 2027-01-07. The rule is not in the repo; it has to be read from the bucket (read-only AWS CLI call that needs your go-ahead) and removed.
2. Production runs code that is not committed. Both production deployments (`wscb1theg6`, `aomk5smc8v`) were built from the dirty working tree. Commit it before anything else.
3. The app already says things it cannot support: a "Verified SHA-256 + TSA" badge although no signature or certificate check exists anywhere in the code, "Notice Sent & Logged" although the only input is a tenant button click, and "Acknowledged by landlord" although anyone holding the link can press the button.
4. The biggest honest differentiator is the independent verifier. Today the app stores RFC 3161 tokens but never validates the signature or the TSA certificate chain (`src/lib/tsa/response.ts` says so). A portable bundle with a verifier that does validate them is what separates this from every "photo inspection app".
5. Smallest set that materially improves the product: stabilize (section 1), fix wording, ship bundle + verifier + sample bundles, add "start a dispute without a move-in inspection", and add the document kinds with the checklist. Everything else is P1/P2 or rejected.

---

## 1. Current-state repository audit

### 1.1 Repository state

| Item | Finding |
|---|---|
| Branch / remote | `main`, 6 commits, no remote (matches hackathon rule) |
| Uncommitted | Modified: `.gitignore`, `amplify.jsonc`, `package.json`, `package-lock.json` (+1640 lines, adapter dependency), `server/backend.ts`, `server/index.ts`, `server/s3.ts`, `server/server.test.ts`, `src/lib/backend.ts`, `src/pages/SignIn.tsx`, `tsconfig.server.json`, `vite.config.ts`. Untracked: `scripts/build-adapter.mjs`, `scripts/verify-adapter-boot.mjs`, `server/app.ts`, `server/credentials.ts`, `server/aws-default-credentials-stub.ts`, `server/vendor-types.d.ts` |
| Why it matters | `server/index.ts` at HEAD only listens when `argv[1]` matches. The adapter imports the file, so HEAD would not start in production. The fix is only in the working tree. `amplify.jsonc` SPA route rewrites are also only in the working tree |
| Ignored but present | `.secrets/` (MinIO and db password files, ignored), `.amplify/`, `dist*`, `*.log` deploy logs, Playwright output |
| Line endings | Git warns LF will become CRLF on 12 files. `.gitattributes` has only two entries. Needs a `* text=auto eol=lf` decision before committing, or the diff noise will bury the real change |
| Local gates today | `tsc` (app and server) clean, `vitest`: 18 files, 161 tests pass, `oxlint` clean. Playwright E2E (10 tests x 2 viewports) not run: it needs Docker and the local Amplify stack |
| Spec drift | `.kiro/specs/mvp/tasks.md` still shows T0, 4, 6.2, 6.3, 11.1 and 2.3 as open although storage, relay, share route and deployment exist. Requirements and README still describe MinIO and "no cloud". `design.md` says "token stored; chain validation not performed in-app" |
| Mojibake | `migrations/20261208153421_...sql` (a comment, already applied to production), the three spec files and several source comments contain broken dash characters. Do not edit the applied migration (checksum risk). Fix specs and comments only |

### 1.2 Frontend

Routes (`src/App.tsx`): `/`, `/signin`, `/properties`, `/share/:token`, `/property/:id/{baseline,move-out,audit,report}`. Pages load lazily except Landing.

Production routing hazard: the Amplify Node adapter serves static assets from a manifest, so every SPA route needs an explicit rewrite in `amplify.jsonc` (`routes`). Any new route (`/verify`, `/start/...`) that is not added there will 404 on refresh in production while working in dev. This must be in the definition of done for every route task.

Components worth noting:

| Area | Files | Observation |
|---|---|---|
| Capture | `LiveCaptureDialog`, `RetroImportDialog`, `GhostCapture`, `saveCapture.ts`, `capture.ts` | Three entry dialogs share one pipeline (hash, TSA or chain, save) |
| Compare | `CompareSlider`, `InspectionStage`, `PhotoStage` | Not redundant: stage is layout, slider and ghost are content |
| Audit | `Audit` page, `ClaimCard`, `ClaimDialog`, `ItemizationDialog`, `SummaryBar` | Fine |
| Report | `Report` page, `ReportView` (print stylesheet), `lib/audit/settlement.ts` | Wording uses "verdicts", "Supported", "Approved" |
| Sharing | `ShareStatusBar` (rendered on the Baseline page), `Share` page | Misplaced: sharing relates to the packet, not the baseline. No revoke button although schema, server and tests support `revoked` |
| Privacy | `PrivacyBanner` (landing), `PrivacyCard` (audit page, holds purge) | Different jobs (info vs control). Little real duplication |
| Repos | `repo/backendRepo.ts` (379 lines), `repo/demoRepo.ts`, `repo/types.ts` | Clean seam: demo and backend share `WorkspaceRepository`. New features go through it |

Honest finding on "redundant screens": there is little true redundancy. The simplification is mostly re-homing (sharing to the export step, the add-evidence entry points to one dialog, steps by mode), not deletion.

### 1.3 Database and RLS (3 migrations, all applied to production)

- 10 tables, all with RLS, `owner_id default auth.uid()`, composite `(parent_id, owner_id)` foreign keys so a row cannot reference another user's parent. Column-level UPDATE grants make `sha256`, `storage_key`, `provenance`, `captured_at` immutable for clients. `hash_chain` has no update or delete policy. `share_events`: tenants may insert only `created`, `notice_sent`, `revoked`; `opened` and `acknowledged` come from the server (service role). `at_utc` is the database clock.
- Storage-key prefix check ties each object to its workspace.
- `audit_runs` exists (input, result, engine_version) but nothing writes to it. Reproducibility is therefore not stored today. The audit result is recomputed on every view, and `AuditResult` does not echo the config it ran with.
- `evidence_items` checks: `phase in (move_in, move_out)`, `room_id not null`, `mime in (jpeg, png, webp, heic)`. All of these block documents and dispute-first work and need an additive migration.
- `workspaces.lease_start not null`: blocks "start a dispute without a move-in record" only if lease start is unknown; the baseline itself is not required by the schema.
- `jurisdiction_note` exists and is unused in the UI.
- `timestamp_tokens.status` supports `pending` and `attempts`, built for a retry job that was never written (tasks 6.3).

### 1.4 API (`server/`, plain Node http, one bundled file)

| Route | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | |
| `POST /api/timestamp` | **none** | Relays a validated 32-byte SHA-256 `TimeStampReq` to DigiCert then Sectigo over plain HTTP. Rate limit is an in-memory fixed window keyed by the first `X-Forwarded-For` value, which a client can set. Not shared between instances. Risk: abuse can get the relay banned by the TSAs and break capture for everyone |
| `POST /api/evidence/upload-url` | JWT, RLS check | Presigned PUT with SSE-S3 and `x-amz-checksum-sha256`, so S3 rejects bytes that differ from the sealed hash. Key `<workspaceId>/<uuid>`, 15 MB cap, image MIME only |
| `POST /api/evidence/urls` | JWT | Presigned GETs, 300 s |
| `DELETE /api/evidence/:id` | JWT | Row delete as user (RLS), then object delete |
| `POST /api/workspaces/:id/purge` | JWT | Deletes rows and the `<id>/` prefix, writes a receipt of counts |
| `GET /api/share/:token`, `POST .../acknowledge` | token, service role | Token lookup by SHA-256, 120 req/min per IP key |

No per-user or per-workspace storage quota exists. Free-tier protection currently relies on nobody uploading much.

### 1.5 Storage and the 30-day rule

- Bucket comes from the Amplify `s3` integration (`BUCKET_NAME`, `BUCKET_REGION`). The repo contains no lifecycle, versioning, policy or public-access configuration for it, and the Amplify CLI has no bucket commands. Local MinIO setup only sets default encryption.
- UNVERIFIED: whether a 30-day expiry rule exists, on what prefix, and whether versioning, TLS-only policy and block-public-access are set in production. Read-only checks are listed in section 9.
- Upload ordering is: presign, insert DB row (and token, chain), PUT object last, delete the row on any failure. The object therefore never exists without a row, and temporary objects do not exist in this design. A `tmp/` prefix is not needed unless an upload-staging design is introduced.
- If a 30-day rule applies to the whole bucket, objects uploaded on 2026-12-08 begin to vanish around 2027-01-07 while their rows, hashes and tokens remain. The app then shows "Photo not on this device" and the evidence is destroyed.

### 1.6 Timestamping and hash chain

- `src/lib/tsa/`: DER writer and reader, `TimeStampReq` builder (`certReq` true, so tokens carry the signer certificate), `TimeStampResp` parser, imprint and nonce check.
- Not implemented: CMS signature verification, signer-certificate checks (EKU, validity), chain to a trusted root, revocation. The code states this in `VERIFICATION_LIMITATION`, but the UI badge `Verified SHA-256 + TSA` (`src/lib/provenance.ts`) and the landing page copy imply more.
- The browser checks the nonce and imprint on every token, so the relay cannot substitute a token. That is real and should be kept.
- Hash chain: `chain_hash = SHA-256(prev || item || captured_at)`, with `captured_at` from the device clock. It proves ordering inside rows the tenant controls. The tenant (or anyone with database write access) can rebuild a whole chain. Its only strength is when the chain tip is covered by something external. Today it is not. The V2 manifest anchor fixes that for exported bundles.
- The retry upgrade from `live_chain` to a real token was never built.
- `captured_at` for live captures is the device clock. It is a reported value, not a trusted one. The TSA `genTime` is the trusted one. The UI and report print `captured_at` as "captured".

### 1.7 Deduction engine (`src/lib/audit/`, `ENGINE_VERSION 1.0.0`)

Pure, integer cents, no clock or randomness. 161 tests pass overall, including a reconciliation invariant. What is good and must be kept: integer half-up depreciation, tenancy months from lease dates only, reconciliation `refund = deposit - allowed`, deterministic ordering.

What conflicts with "transparent assessment, not verdict":

| Behavior | Why it is a problem |
|---|---|
| Outcome names `approved`, `disputed_*`, label "Line-by-line verdicts" | Reads as a ruling |
| Missing invoice on a charge at or above the threshold gives `allowed = 0` | Whether an invoice is required differs by jurisdiction and by item. The engine asserts a rule. It should report "documentation not provided" and carry the amount as pending, with a best case and a worst case |
| Pre-existing match is by tag text typed by the tenant on the tenant's photo, against a defect tag the tenant typed on the claim | The "evidence" is two tenant-typed strings. Explicit item links are stronger than room + tag matches, and the output does not distinguish them |
| Useful-life table (paint 36 months etc.) | An assumption, presented only as "fixed rules". It has to be listed as an assumption and be switchable |
| `AuditResult` omits the config and the input hash | Cannot be independently re-run from the result alone |
| Production config differs from engine default | `APP_AUDIT_CONFIG` sets the itemization threshold to 100,000 (INR 1,000) while the default is 5,000 cents |
| Tenancy length is derived from `lease.endISO` | The lease end, not the actual move-out date. Fine for MVP; make the label say so |
| Unused persistence | `audit_runs` never written |

### 1.8 Tests

- Vitest (161): audit engine, dates, itemization, settlement, TSA, hash and chain, EXIF, capture, share status, demo seed, UI screens and components, theme, evidence store, server router and relay.
- Playwright (`tests/e2e/full-flows.spec.ts`): 10 flows on desktop and phone, all against the local stack with a fixed `baseURL` and global setup that depends on local services. Asserts the strings `Verified SHA-256 + TSA` and `Unacknowledged - Notice Sent & Logged (UTC)`, so wording fixes must update these in the same commit.
- `scripts/smoke.mjs` (demo and public routes, no account creation) and `scripts/check-rls.mjs` (two throwaway users, local or preview only).
- Missing: any test of verification, any production-targeted test, any test of the adapter-built artifact serving a deep link.

### 1.9 Deployment

- `amplify.jsonc`: `npm ci`, `node scripts/build-adapter.mjs`, output `.amplify`, explicit SPA rewrites, Amplify auth email and password with 10-character minimum.
- Production URL `https://handoverproof.amplify.app`, two production deployments logged on 2026-12-08, 3 migrations applied, `/health` and `/` answered 200.
- `environments.preview` exists. UNVERIFIED: whether preview has its own bucket and database. It is the only acceptable target for destructive tests (purge, RLS two-user).
- No CSP or security headers on static responses (task 12.1 open). Whether `amplify.jsonc` supports custom headers is UNVERIFIED.
- Email verification delivery in production is UNVERIFIED (the sign-in copy now tells users to check their inbox).

### 1.10 Hackathon submission state

README is the MVP README ("Working name", local setup only, no cloud link, no screenshots, no mention of the verifier). `docs/toolkit-proof.md` covers the local run. Requirements 1 to 5 are mostly met. Open items from the original task list: 6.3 retry, 12.1 CSP, 12.2 accessibility pass, 12.4 README and branding. Naming is inconsistent: package and repo `handoverproof`, product `ClearDeposit`, `src/lib/brand.ts` decides the UI name.

---

## 2. Feature matrix

| Feature | Decision | Notes |
|---|---|---|
| Zero-login demo (`Unit 4B`, in-browser seed) | **Retain** | Must stay one click from the landing page and write nothing to the server |
| Tier 1 live capture (SHA-256, RFC 3161, chain fallback) | **Retain**, relabel | Remove "Verified" until the verifier has run |
| Tier 2 retroactive import | **Retain**, add optional import-time timestamp | Label constant unchanged. See decision D2 |
| Ghost overlay, compare slider | **Retain** | Core differentiator for move-out, no change |
| Hash-chain fallback | **Retain**, refactor | Add retry upgrade, state limits, cover tip by the manifest anchor |
| Deduction engine v1 | **Refactor** into versioned v2 | Keep v1 frozen and exported for reproduction; v2 changes vocabulary, adds pending/range and calculation steps |
| Itemization request message | **Retain** | Wording review only |
| Settlement proposal message | **Refactor** | Same generator, new vocabulary, includes a range when items are pending |
| Settlement report (print view) | **Refactor** | Add assumptions, calculation steps, evidence-strength column, anchor info. Keep print stylesheet |
| Share link, `opened`, `acknowledged` | **Refactor** | Rename user-facing text, add revoke, bind acknowledgement to a packet hash |
| "Log notice sent" button | **Refactor** | "Log that I shared this link". Never claims delivery |
| `UNACKNOWLEDGED_LABEL` exact string (requirements 5.3) | **Replace** (needs your approval) | Spec change |
| Purge, per-item delete | **Retain** | Add confirmation that bundles already exported are not affected |
| `ShareStatusBar` on Baseline page | **Consolidate** | Move to the export step |
| Live, Retro and Ghost entry dialogs | **Consolidate** the entry points into one "Add evidence" dialog with three methods; keep `GhostCapture` as is | Share one pipeline already |
| `PrivacyBanner` and `PrivacyCard` | **Retain**, add retention statement | Not duplicates |
| `Properties` list, `PropertyLayout`, stepper | **Refactor** | Mode-aware steps |
| Evidence kinds (agreement, receipt, invoice, deduction statement, correspondence) | **Add** (one column, not new tables) | See design |
| Coverage checklist | **Add** | Pure function, counts only, no score |
| Evidence bundle export (ZIP) | **Add** | Browser-built, STORE-only |
| Verifier library, browser Verify page, CLI | **Add** | Core P0 |
| Sample bundles (valid and tampered) | **Add** | Static assets in `public/`; the Verify page can be judged without an account |
| `audit_runs` | **Retain**, start writing | At export time only |
| MinIO local dev stack | **Retain** | No change |
| `/api/timestamp` open relay | **Refactor** | Require JWT; trust the platform's client IP header |
| `jurisdiction_note` | **Retain**, optional surface | Free text in the report only. No rules engine |
| Server-side PDF, AI chat, damage detection, blockchain, payments, marketplace, subscriptions, native apps | **Remove from consideration** | Out of scope |

---

## 3. Gap analysis

| Prompt requirement | Current | Gap | Proposed |
|---|---|---|---|
| Stabilize: checkpoint | Production built from dirty tree | No commit contains the deployed code | V0.1 |
| Stabilize: S3 retention | Unknown rule, possibly 30-day expiry | Evidence loss risk, no check in code | V0.2 |
| Stabilize: smoke and E2E | Local-only E2E, demo-only smoke | Nothing targets production | V0.4 plus section 9 |
| Notice and acknowledgement wording | Implies delivery and identity | Misleading | V0.3 |
| Protect / Dispute / Verify | Single linear "baseline, move-out, audit, report" flow | No dispute-first start, no verify | V3.1, V3.2 |
| Evidence kinds | Photos only, rooms required | Documents blocked by DB checks and MIME list | V2.1, V2.3 |
| Independent provenance attributes | One `provenance` value mixes acquisition, time and date source | Four attributes not separated | V2.2 |
| Coverage checklist | None | | V2.5 |
| Assessment instead of verdict | Verdict vocabulary, `allowed = 0` for missing invoices | | V2.6 |
| Reproducible versioned results | `engineVersion` only, config not in result, `audit_runs` unused | | V2.6, V2.7 |
| Portable bundle | None | | V2.7 |
| Manifest anchor | None | | V1.2, V2.7 |
| Verifier library, browser, CLI | Token imprint check only | No signature, no chain, no archive handling | V1.x |
| Explicit failure and indeterminate states | Boolean `ok` | | V1.5 result model |

---

## 4. Challenges to the requirements

These are the places where I disagree with, narrow or reorder what was asked.

1. **Anchoring the manifest does not make the evidence trustworthy; it freezes a bundle.** A manifest RFC 3161 token proves the exact manifest bytes existed at export time. It stops a third party from swapping files and hashes together after export. It does not stop a tenant from exporting fabricated material, and a fresh bundle assembled from other files gets a fresh, later anchor. For items without their own token (hash-chain, retroactive, documents) the anchor gives only "existed no later than export". The UI, report and docs must say exactly that. I rejected tenant-held signing keys (key loss, no identity binding, no extra assurance over a TSA token) and anything on a blockchain.
2. **"Validate signatures and trust chains" has two limits that must be shown, not hidden.** Revocation cannot be checked offline, so a TSA certificate revoked after signing cannot be detected. Trust depends on the list of roots shipped with the verifier. Both appear in every result as limitations. Certificates are checked as of the token's `genTime`, not today, otherwise every old token fails when the TSA certificate expires.
3. **Do not report one "valid" flag.** Three independent axes: (A) bundle integrity, (B) time evidence per item, (C) calculation reproducibility. One badge would merge a pass on file hashes with a self-reported EXIF date.
4. **Browser verifier is a convenience, not an independent check.** If the landlord's only tool is a page served by the tenant's product, the trust loop is circular. The independent paths are the CLI (built from source) and the manual `openssl ts -verify` commands printed in each bundle's `VERIFY.txt`. The Verify page sends nothing off-device and a test asserts zero network calls during verification.
5. **STORE-only ZIP, not general ZIP.** Our bundles hold JPEG, PDF and small JSON, which do not compress. STORE removes decompression bombs by construction (compressed size equals uncompressed size). A verifier that accepts DEFLATE needs size accounting and ratio limits for no benefit. Re-zipped bundles are rejected with a clear message and the CLI can read an unpacked folder. DEFLATE support is P2.
6. **No new runtime dependencies for the verifier (recommended).** A hand-written strict ZIP reader/writer (about 200 lines), canonical JSON (integers only, so RFC 8785 collapses to key sorting), and a minimal CMS SignedData and X.509 verifier on top of the existing `der.ts` using Web Crypto, failing closed on anything outside the supported profile (SHA-256 or SHA-384, RSA 2048+ PKCS#1 v1.5 or PSS, ECDSA P-256 or P-384). The alternative is `pkijs` with `asn1js`, which adds several hundred KB and a transitive surface to security-critical code. Decision gate at the end of spike V1.1: if the hand-written verifier does not match `openssl ts -verify` on the real and generated corpus, fall back to `pkijs`.
7. **Unitemized charges are "pending documentation", not "$0 disputed".** Whether a missing invoice defeats a charge depends on the jurisdiction. The engine should show the refund as a range: best case (pending charges not allowed) and worst case (pending charges allowed in full). The single `refundDue` number remains as "if only documented charges are counted".
8. **Documents widen the privacy exposure.** Receipts and agreements carry account numbers and names. Share links currently expose all evidence. Documents default to "not included in landlord share and export" until the tenant ticks them, and the export screen lists exactly what goes in.
9. **EXIF GPS and device data inside original photos are not stripped** (stripping changes the hash). The export screen says so.
10. **Retention: separate rules for temporary uploads and demo artifacts are not needed today.** Nothing is staged in S3 and the demo is static. Creating a `tmp/` prefix or demo prefix only to write rules for them adds moving parts. The V2 rule set is: committed evidence never expires automatically, abort incomplete multipart uploads after a day (free, standard), and a reserved `tmp/` rule only if staging is ever introduced.
11. **"Acknowledgement" needs a subject.** An acknowledgement of a live-updating share page is an acknowledgement of nothing in particular. The share snapshot hash is recorded in the acknowledgement event (P1). Identity is never verified, and the text says so.
12. **Dispute-first without a baseline is mostly already possible.** The schema does not require move-in photos. What blocks it is routing, required `lease_start`, and empty-state copy. The engine needs an explicit "tenancy length unknown, depreciation not applied" state instead of guessing.
13. **Not a unified evidence score.** The checklist reports present, missing, and not applicable, with counts. No percentage and no outcome prediction.

---

## 5. Requirements by priority

### P0 (blocks a credible submission)

- R-P0-1 Git checkpoint of deployed code (V0.1)
- R-P0-2 Committed evidence never auto-expires; retention rules documented and applied with approval (V0.2)
- R-P0-3 Remove unsupported claims: "Verified", "Notice Sent", "Acknowledged by landlord", "verdicts" (V0.3)
- R-P0-4 Production smoke plan and read-only script (V0.4)
- R-P0-5 Verifier library with the three-axis result model, strict ZIP, canonical manifest, RFC 3161 signature, certificate and chain validation (V1.x)
- R-P0-6 Evidence bundle export with manifest anchor, audit input and result versioned inside (V2.7)
- R-P0-7 Public `/verify` page and CLI, plus a valid and a tampered sample bundle (V1.6, V3.1)
- R-P0-8 Landing page with three entry points, demo preserved (V3.1)
- R-P0-9 Start a dispute without a move-in record (V3.2)
- R-P0-10 Provenance attributes kept independent in data, UI, report and manifest (V2.2)

### P1

- Evidence kinds and document upload, share/export inclusion toggle (V2.1, V2.3)
- Coverage checklist (V2.5)
- Engine v2: assessments, pending range, assumptions, calculation steps, `audit_runs` written (V2.6)
- Import-time timestamp for Tier 2 and documents (V2.4, decision D2)
- Retry upgrade for hash-chain items
- Share revoke button, acknowledgement bound to snapshot hash (V3.4)
- JWT on `/api/timestamp`, correct client IP source (V0.5)
- Per-workspace storage quota (V2.3)
- Storage integrity check (HEAD each object, compare stored SHA-256 checksum) (V2.8)
- Consolidated Add-evidence dialog, sharing moved to export step (V3.3)
- CSP and security headers if the platform supports them (V4.1)

### P2

- DEFLATE ZIP support with ratio limits
- Second TSA anchor on the manifest
- Plain-text report to HTML or PDF inside the bundle
- Reconciliation script (rows vs objects)
- S3 versioning or object lock for committed evidence (cost and complexity, only if requested)
- Localization of report text and currency formats

---

## 6. Route and UI changes

| Route | Today | V2 |
|---|---|---|
| `/` | Landing with demo button and sign-in | Three entry cards (Protect, Dispute, Verify) above a one-click demo button. Demo link unchanged: `/property/demo-.../baseline` stays valid |
| `/start/protect`, `/start/dispute` | n/a | Sign-in-gated create form. Dispute asks for deposit, move-out date, optional move-in date |
| `/properties` | List | Same list, mode badge, two "New" buttons |
| `/verify` | n/a | Public drop zone, result panel, sample bundle buttons, CLI instructions. Lazy chunk |
| `/property/:id/baseline` | Step 1 | Protect mode step 1 (unchanged URL) |
| `/property/:id/move-out` | Step 2 | Protect mode step 2 (unchanged) |
| `/property/:id/evidence` | n/a | Dispute mode step 1: all evidence kinds, checklist panel |
| `/property/:id/audit` | Step 3 | Same URL, titled "Claims and assessment" in both modes |
| `/property/:id/report` | Step 4 | Same URL; report view plus Export bundle and Share sections (sharing moved here) |
| `/share/:token` | Landlord view | Same; wording changes; shows evidence strength, not only labels |

Rules for the redirect layer: unknown mode defaults to protect so existing workspaces behave exactly as now. Every new path must be added to `amplify.jsonc` `routes` and to the production smoke list.

Stepper by mode:
- Protect: Baseline, Move-out diff, Claims and assessment, Report and export
- Dispute: Evidence, Claims and assessment, Report and export (a "Add move-in photos" link stays available in the evidence step)

---

## 7. Database and API changes with backward compatibility

All migrations are additive: new columns have defaults, constraints are widened, nothing is dropped. Old application code keeps working against the new schema, which matters because Amplify applies migrations before it swaps the build. Rollback is a manual SQL script kept in the migration header comment (confirm whether the Amplify migration tool supports down scripts: UNVERIFIED).

### Migration `evidence_kinds_and_modes` (V2.1)

```sql
-- workspaces
alter table public.workspaces add column mode text not null default 'protect'
  check (mode in ('protect','dispute'));
alter table public.workspaces alter column lease_start drop not null;
alter table public.workspaces add constraint workspaces_protect_has_start
  check (mode = 'dispute' or lease_start is not null);

-- evidence_items
alter table public.evidence_items add column kind text not null default 'photo'
  check (kind in ('photo','agreement','receipt','invoice','deduction_statement','correspondence','inspection_report','other_document'));
alter table public.evidence_items add column in_packet boolean not null default true;  -- share/export inclusion
alter table public.evidence_items alter column room_id drop not null;
alter table public.evidence_items add constraint evidence_photo_has_room check (kind <> 'photo' or room_id is not null);
-- widen phase and mime (constraint names to be confirmed against production with \d)
alter table public.evidence_items drop constraint evidence_items_phase_check;
alter table public.evidence_items add constraint evidence_items_phase_check check (phase in ('move_in','move_out','other'));
alter table public.evidence_items drop constraint evidence_items_mime_check;
alter table public.evidence_items add constraint evidence_items_mime_check
  check (mime in ('image/jpeg','image/png','image/webp','image/heic','application/pdf','text/plain'));

-- claims
alter table public.claims add column invoice_item_id uuid;
alter table public.claims add foreign key (invoice_item_id, owner_id)
  references public.evidence_items (id, owner_id) on delete set null (invoice_item_id);
```

`in_packet` is not in the column-level UPDATE grant list today (`room_id, note, tags, flags`), so the migration also grants update on `in_packet`. The immutable columns (`sha256`, `storage_key`, `provenance`, `captured_at`, `kind`) stay immutable.

Back up before applying to production. The mechanism is UNVERIFIED (see blockers). Apply to local and preview first, run `scripts/check-rls.mjs` extended for the new columns (two-user test that user B cannot link to user A's invoice item).

No new tables in P0 or P1. `audit_runs` is reused. A `bundle_exports` log table is deliberately not proposed: the bundle is the record and verification must not depend on the database.

### API changes

| Change | Compatibility |
|---|---|
| `POST /api/evidence/upload-url`: MIME allow-list adds `application/pdf`, `text/plain`; accepts optional `kind`; enforces per-workspace quota (proposed 100 items and 300 MB) | Old clients send images only and are unaffected |
| `POST /api/evidence/urls`: documents returned with `response-content-disposition=attachment` | Additive |
| `POST /api/timestamp`: require `Authorization: Bearer` (P1). Ship in two steps: log-only, then enforce | `requestTimestamp` in `src/lib/tsa/client.ts` currently posts without a token, so the client change must be deployed before the server starts enforcing |
| `GET /api/share/:token`: snapshot gains `schemaVersion`, `kind`, `inPacket` filtering, `snapshotSha256` | Additive fields; the landlord page ignores unknown fields |
| `POST /api/share/:token/acknowledge`: records `snapshotSha256` in the event | Needs a nullable `detail text` column on `share_events` (small migration, V3.4) |
| `GET /api/workspaces/:id/integrity` (P1) | New |
| Engine: `runAudit` v1 stays exported unchanged; `runAssessment` v2 added | Old reports are reproducible with v1 |

---

## 8. Evidence bundle format and verification trust model

Full specification: `design.md`, sections 4 to 6. Summary:

```
cleardeposit-bundle-<yyyymmdd>-<8 hex>.zip     (STORE only, fixed 1980-01-01 timestamps, sorted entries)
  manifest.json            canonical JSON; the bytes ARE the canonical form
  manifest.tsr             RFC 3161 token over SHA-256(manifest.json bytes), certs embedded
  evidence/<id>.<ext>      original files, byte-identical to what was hashed
  timestamps/<id>.tsr      per-item tokens (Tier 1, and Tier 2 or documents if D2 is accepted)
  audit/input.json         canonical, versioned
  audit/result.json        canonical, versioned
  report.txt               generated from result.json, listed in the manifest
  VERIFY.txt               what each check means and the manual openssl commands
```

Trust model in one paragraph: the verifier trusts only (1) its own code, (2) its pinned list of time-stamping roots, (3) the bytes of the archive. It never contacts any server. It proves that every listed file hashes to the manifest, that the manifest hashes to the value signed by a TSA whose certificate chains to a pinned root and was valid at the signing time, and that recomputing the audit from the included input under the named rules version reproduces the included result. It proves nothing about who took a photo, where, or when, and says so in every output.

Result model: Axis A integrity (`intact_anchored`, `intact_unanchored`, `tampered`, `indeterminate`), Axis B per item time evidence (`rfc3161_verified`, `rfc3161_unverifiable`, `hash_chain_only`, `self_reported`, `none`), Axis C reproducibility (`reproduced`, `mismatch`, `not_reproducible`). CLI exit codes: 0 intact and anchored and reproduced; 1 tampered or mismatch; 2 indeterminate or unanchored or not reproducible; 3 usage or unreadable input.

---

## 9. Security risks and mitigations

| # | Risk | Mitigation | Test |
|---|---|---|---|
| 1 | Path traversal (`../`, absolute, `C:\`, backslash, NUL, Unicode bidi, over-long) | Strict name grammar `^[a-z0-9._-]+(/[a-z0-9._-]+){0,2}$` with a leading-dot and `..` ban; verifier never writes files; CLI `--extract` is not offered | Fixtures for each pattern |
| 2 | Duplicate or case-colliding names (Windows) | Reject, case-insensitively | Fixture |
| 3 | Zip bomb, huge entry counts | STORE only; caps: 250 MB total, 1,000 entries, 30 MB per entry, 2 MB manifest, 64 KB per token; checked against the central directory before any read | Fixtures |
| 4 | Local header and central directory disagree; data descriptors; ZIP64; encryption flag; trailing data; overlapping entries | Reject all as `malformed`; verify offsets are inside the file and do not overlap | Fixtures |
| 5 | Manifest swap (both files and hashes replaced) | Anchor token over the exact manifest bytes; certificate chain to pinned root | Replace manifest, replace both, replace manifest and reuse old token |
| 6 | Forged token (valid TSTInfo, wrong signature; self-signed TSA cert; EKU missing; cert not in ESSCertID; signedAttrs messageDigest wrong) | Full CMS check, EKU timeStamping, chain to pinned roots, SHA-1 and weak keys rejected | OpenSSL-generated corpus with each flaw, real DigiCert and Sectigo tokens as positives |
| 7 | Token for a different hash, or token's imprint algorithm not SHA-256 | Compare to recomputed file or manifest hash; reject other algorithms | Fixture |
| 8 | ASN.1 parser attacks (deep nesting, length overflow, indefinite length, huge OIDs) | Depth limit, length checks against remaining bytes, reject indefinite length, cap element count | Fuzz-style table tests |
| 9 | Prototype pollution and numeric tricks in JSON | Parse into null-prototype objects, reject `__proto__`, `constructor`, `prototype` keys, floats, integers beyond 2^53, duplicate keys | Fixtures |
| 10 | Forged date claims | Report states the TSA proves "existed by", never capture date or place. A reported EXIF date later than `genTime` is flagged as inconsistent | Unit tests on wording and flag |
| 11 | Terminal and HTML injection from names and notes | CLI strips control characters; React escapes; no `dangerouslySetInnerHTML`; report is plain text | Fixture with ANSI and RTL characters |
| 12 | Verifier page exfiltrates bundle | Zero network requests during verification; CSP `connect-src 'self'`; a Playwright test fails on any request | E2E |
| 13 | Trust list rot or tampering | Roots are compiled in with SPKI SHA-256 and expiry; documented update procedure; `--trust-root` lets a reviewer substitute their own list | Unit |
| 14 | `/api/timestamp` abuse | JWT required; per-user and per-IP limits using the platform's trusted header; response cap already 64 KB | Server test |
| 15 | Uploaded documents: active content, mislabeled MIME | Download as attachment, `nosniff`, no inline preview in v1, MIME checked by magic bytes (`%PDF-`) in the browser before upload, upload checksum bound to the sealed hash. No malware scanning (disclosed) | Server and UI tests |
| 16 | Oversharing documents to landlord | `in_packet` default off for documents; export screen lists inclusions | UI test |
| 17 | Share token leakage | Unchanged hashed storage, 30-day expiry, add revoke; tokens in `localStorage` (already) | E2E |
| 18 | New columns bypass RLS | Composite FKs carry `owner_id`; extend `check-rls.mjs` for `invoice_item_id` and `in_packet` | Script |
| 19 | Loss of committed evidence by lifecycle rule | V0.2; integrity check endpoint (V2.8) | Smoke |
| 20 | Time source: device clock mistaken for trusted time | UI and report always label `captured_at` for live capture as "device clock (reported)" and the TSA time as the only external time | Snapshot tests |

---

## 10. AWS cost and retention

Rule 1 (free tier only, no new services). V2 adds no AWS service, function, queue, database or domain. Everything new runs in the existing Node server, the browser or the existing database.

| Resource | Use in V2 | Free-tier note (confirm against the account's plan before relying on it) |
|---|---|---|
| S3 storage | Photos and documents, up to the proposed quota of 300 MB per workspace | Standard S3 Free Tier is 5 GB, 20,000 GET and 2,000 PUT per month for 12 months on legacy accounts. Newer accounts are on a credit-based free plan. UNVERIFIED which applies |
| S3 requests | 1 PUT per upload. Presigned GET per displayed item. Export builds in the browser from presigned GETs (up to 100 per export). Integrity check: 1 HEAD per item | Fits comfortably at demo scale. Bundle export does not store anything on S3 |
| Data transfer out | Export downloads originals once per export | Within the 100 GB per month free allowance for demo scale |
| Amplify hosting and compute | Same single Node server, one added route | UNVERIFIED: Amplify Gen 3 free-tier limits. Check the console before enabling anything that raises traffic |
| Third-party TSAs | One extra token per export (manifest anchor) and optionally one per Tier 2 import | Free public services. Terms and rate limits still unchecked (open item T0 from the MVP). UNVERIFIED |
| Lifecycle rules | No cost for expiration rules | |

Retention policy proposal:

| Class | Location | Rule |
|---|---|---|
| Committed evidence (photos, documents) | `<workspaceId>/<uuid>` | No expiration. Deleted only by the tenant (item delete or purge) |
| Incomplete multipart uploads | Whole bucket | Abort after 1 day. Not used today; safe default |
| Temporary uploads | None exist | No rule. If a staging prefix is ever added, `tmp/` expires after 1 day |
| Demo artifacts | None in S3 (static in the app) | No rule |
| Exported bundles | Browser only, never stored | Not applicable |
| Noncurrent versions | Only if versioning is on (UNVERIFIED) | If on, expire noncurrent versions after 30 days |

Read-only checks to run **after your go-ahead** (all are describe/get calls, nothing is changed):

```
aws s3api get-bucket-lifecycle-configuration --bucket <BUCKET_NAME>
aws s3api get-bucket-versioning              --bucket <BUCKET_NAME>
aws s3api get-bucket-encryption              --bucket <BUCKET_NAME>
aws s3api get-public-access-block            --bucket <BUCKET_NAME>
aws s3api get-bucket-policy                  --bucket <BUCKET_NAME>
aws s3api list-objects-v2 --bucket <BUCKET_NAME> --max-items 5
```

If a 30-day rule is present, the remedy is `put-bucket-lifecycle-configuration` or `delete-bucket-lifecycle` (a change to production, so a separate approval). Back up the existing configuration JSON into `docs/ops/` first.

---

## 11. Dependency-ordered implementation tasks

See `tasks.md` for IDs, acceptance criteria, regression tests and estimates. Order:

```
V0.1 checkpoint ──┬─ V0.3 wording ─────────────────────────────┐
                  ├─ V0.2 retention (needs your approval) ─────┤
                  └─ V0.4 smoke plan/script                    │
V1.1 spike ─ V1.2 manifest/canonical ─ V1.3 zip ─ V1.4 tsr verify ─ V1.5 verifyBundle ─ V1.6 CLI
V2.1 migration ─ V2.2 attributes ─┬─ V2.3 documents ─ V2.5 checklist
                                  ├─ V2.4 import-time stamps (D2)
                                  └─ V2.6 engine v2 ─ V2.7 bundle export (needs V1.2, V1.3, V2.2, V2.6)
V3.1 landing + /verify (needs V1.5) ─ V3.2 dispute-first ─ V3.3 consolidation ─ V3.4 sharing
V4.1 release hardening, README, E2E, prod smoke
```

V1.x and V2.1 to V2.2 are independent and can proceed in parallel. V1.x can be built and tested without touching the app.

---

## 12. Estimates, blockers and open decisions

Estimates are focused-engineering days, one developer, including tests. They are ranges, not commitments.

| Block | Days | Main uncertainty |
|---|---|---|
| V0 Stabilize (checkpoint, wording, retention doc, smoke script) | 2 to 3 | Waiting on approvals |
| V1 Verifier (spike, manifest, zip, TSR and chain, orchestration, CLI) | 8 to 12 | CMS and X.509 edge cases on real tokens; the pkijs fallback saves time but adds a dependency |
| V2 Evidence, engine v2, export (migration, attributes, documents, checklist, engine, bundle) | 10 to 14 | Engine vocabulary change touches many UI strings and tests |
| V3 UX (landing, verify page, dispute-first, consolidation, sharing) | 6 to 8 | Mode-aware stepper and demo regression |
| V4 Hardening and submission | 3 to 4 | Prod smoke surprises |
| Total | about 29 to 41 | |

The competitive core (V0, V1, V2.1, V2.2, V2.7, V3.1, V3.2) is about 18 to 25 days. If time is short, cut V2.3 to V2.6 and V3.3 to V3.4 first, but keep V0.3 (wording) in all cases.

Blockers and unknowns:

1. Your approval to run the read-only S3 checks, and later any lifecycle change. No AWS call has been made.
2. Whether `preview` has a separate bucket and database. Without it, no destructive production-like testing is possible.
3. A way to back up the production database before migration (mechanism unknown).
4. TSA terms and rate limits for DigiCert and Sectigo (open since the MVP).
5. Production email delivery for sign-up verification, needed for any scripted account flow.
6. Whether Amplify static responses can carry custom headers (CSP).
7. Public-TSA reachability from production compute over plain HTTP (the relay works locally; production behavior is untested in the code).

Decisions needed from you:

- D1: Replace the required exact string `Unacknowledged - Notice Sent & Logged (UTC)` (requirements 5.3) with factual wording. Proposed: `No acknowledgement recorded. Link shared by tenant (self-logged, UTC)`.
- D2: Timestamp Tier 2 imports and documents at import time (new attribute, label constants unchanged). This slightly extends hackathon rule 4, which defines Tier 1 by the presence of a token. I believe it is consistent as long as the Tier 2 label never changes, but it is your rule.
- D3: Hand-written verifier (recommended) or `pkijs`.
- D4: Whether engine v2 may rename outcome codes in stored data. Nothing is stored today, so this is free now and costly later.
- D5: Line endings policy for the checkpoint (`* text=auto eol=lf` recommended).
- D6: Single product name for the UI, README and package (`ClearDeposit` vs `handoverproof`).
