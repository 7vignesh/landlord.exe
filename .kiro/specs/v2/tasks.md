# Implementation plan: ClearDeposit V2 (draft)

Nothing below is started. Requirement numbers refer to `requirements.md` (R1 to R7). Size: S = under 1 day, M = 1 to 3 days, L = 3 to 6 days. Every task ends with the gates: `npm run typecheck`, server typecheck (`tsc --noEmit -p tsconfig.server.json`), `npm test`, `npm run lint`. Do not run `aws amplifygen3 deploy`, any AWS CLI call, or create a remote without the user's go-ahead (hackathon rules). Do not apply a migration to production before a backup path is confirmed.

Order: V0 (stabilize) first. V1 (verifier) can proceed in parallel with V2.1 and V2.2. V3 follows V1.5 and V2.2. V4 last.

## V0 Stabilize (P0)

- [ ] V0.1 Git checkpoint (S)
  - Decide line endings (`.gitattributes`: `* text=auto eol=lf`), then `git add --renormalize .` only if the user agrees.
  - Run gates plus `npm run build:adapter` and `node scripts/verify-adapter-boot.mjs`.
  - Commit in three groups: (a) adapter and server entry (`scripts/build-adapter.mjs`, `scripts/verify-adapter-boot.mjs`, `server/app.ts`, `server/index.ts`, `server/credentials.ts`, `server/aws-default-credentials-stub.ts`, `server/vendor-types.d.ts`, `server/backend.ts`, `server/s3.ts`, `server/server.test.ts`, `vite.config.ts`, `tsconfig.server.json`, `package.json`, `package-lock.json`, `.gitignore`, `amplify.jsonc`); (b) sign-in copy (`src/lib/backend.ts`, `src/pages/SignIn.tsx`); (c) docs (`.kiro/specs/v2/`).
  - Local tag `prod-2026-12-08` with deployment IDs `wscb1theg6` and `aomk5smc8v` in the message. Do not push. Do not create a remote.
  - Update `.kiro/specs/mvp/tasks.md` statuses to match reality.
  - Acceptance: `git status` clean except ignored files; HEAD builds with `npm run build:adapter`; `server/index.ts` at HEAD starts listening when imported; 161 tests still pass; `git diff <tag> HEAD --stat` shows only docs and spec changes after the tag.
  - Regression: `scripts/verify-adapter-boot.mjs` output.
  - Blocker: line-ending decision (D5).

- [ ] V0.2 Retention audit and fix (S, plus waiting time)
  - With approval, run the six read-only commands in plan section 10 and paste outputs into `docs/ops/s3-retention.md`.
  - Write the target lifecycle JSON at `docs/ops/s3-lifecycle.json`: no expiration for committed evidence; abort incomplete multipart uploads after 1 day; commented reserved `tmp/` rule not applied.
  - If a 30-day expiry exists, ask for approval, save the old JSON in the doc, then apply the replacement.
  - Add `scripts/check-bucket-posture.mjs` (read-only, uses the SDK commands above) that fails if any rule expires an object outside `tmp/`, if public access is not fully blocked, or if default encryption is not on.
  - Acceptance: documented outputs; no rule expires keys of the form `<uuid>/<uuid>`; check script exits 0; one HEAD of the oldest object succeeds.
  - Regression: `GET /api/evidence/urls` for an old workspace returns working URLs after the change. Calendar reminder 2027-01-08 to HEAD the first Dec 8 object.
  - Blockers: your approval; AWS credentials with `s3:GetLifecycleConfiguration` and related permissions; bucket name.
  - Requirements: R1.2.

- [ ] V0.3 Wording and claims correction (S to M)
  - `src/lib/provenance.ts`: change `live_tsa` badge text to `SHA-256 + RFC 3161 token (not validated in app)` until V3.1 enables validation; adjust `PROVENANCE_EXPLANATIONS`. Tier labels (`PROVENANCE_LABELS`) do not change.
  - `src/lib/share.ts`: new constants for the five share states per R1.3, including the replacement of `UNACKNOWLEDGED_LABEL` (decision D1). Keep the event kind names in the database unchanged (`notice_sent` etc.).
  - `ShareStatusBar`: button "Log that I shared this link"; heading "Sharing record"; remove "Notice" wording.
  - `Share` page: "Receipt acknowledged through this link. Identity is not verified."
  - `ReportView`, `settlement.ts`, `ClaimCard`, `badges.tsx`: replace "verdicts" with "assessments" now (labels only, engine codes unchanged until V2.6).
  - Landing copy: remove "Verified" and "caught" phrasing.
  - Update `src/lib/share.test.ts`, `src/test/ui.screens.test.tsx`, `tests/e2e/support.ts`, `tests/e2e/full-flows.spec.ts` in the same commit. Add the forbidden-terms snapshot test from design section 8.
  - Acceptance: no user-facing string contains "delivered", "received by", "Notice Sent", "Verified" (outside a validated state), "verdict"; all existing flows pass.
  - Requirements: R1.3, R1.4, R4.8 (partial).
  - Blocker: D1.

- [ ] V0.4 Production smoke plan and script (M)
  - Write `docs/ops/prod-smoke.md` from the appendix below.
  - `scripts/prod-smoke.mjs <baseUrl>`: read-only checks (no account creation, no writes): `/`, every SPA deep link returns the HTML shell with status 200, `/api/health`, unknown API route is JSON 404, unauthenticated tenant routes return 401, share route with a malformed token returns 404 JSON, security headers present on API, demo workspace loads and produces zero `/api` requests, no console errors, no horizontal overflow at 390x844.
  - Extend `scripts/smoke.mjs` instead of duplicating where possible.
  - Acceptance: script exits non-zero on any failure; run against local build first, then production (a GET-only run is allowed after the user approves the target).
  - Regression: existing `scripts/smoke.mjs` still passes.
  - Requirements: R1.5.

- [ ] V0.5 Timestamp relay hardening (S) (P1)
  - Ship client first: `requestTimestamp` sends the user's bearer token. Server logs missing tokens for one release, then enforces. Rate limit per user id and per platform-supplied client IP (confirm which header the Amplify front end sets: UNVERIFIED).
  - Acceptance: unauthenticated request returns 401 after enforcement; capture still works; limiter test for spoofed `X-Forwarded-For`.
  - Regression: `server/server.test.ts` relay tests, capture tests.
  - Requirements: R1.6.

## V1 Verifier (P0)

- [ ] V1.1 Spike and corpus (M)
  - Capture at least two real tokens each from DigiCert and Sectigo over fixed test hashes (only hashes leave the machine). Record signature algorithms, embedded certificates, whether DER or BER, and root subjects.
  - Create a local test PKI with OpenSSL (root, intermediate, TSA certificate with critical EKU timeStamping) and generate valid and deliberately broken tokens (list in design section 8). Commit scripts and outputs under `tests/fixtures/tsr/`.
  - Prove or disprove: does a minimal Web Crypto verifier agree with `openssl ts -verify` on the whole corpus? Decision gate D3: continue hand-written, or switch to `pkijs`.
  - Check TSA terms of use and rate limits and record them in `docs/ops/tsa-terms.md`.
  - Acceptance: corpus with expected outcome table; written decision on D3; TSA terms recorded or flagged unreadable.
  - Blockers: network access to the TSAs; terms may restrict automated use.

- [ ] V1.2 Canonical JSON and manifest (M)
  - `canonical.ts`, `manifest.ts` with strict validation and builders; `tsconfig.verify.json` that exposes no DOM or Node types.
  - Acceptance: rejection tests from design 4.3; round-trip property test; type-check fails if a DOM or Node API is referenced (a test file that does so is expected to fail to compile in a negative test script).
  - Regression: existing `hash.test.ts`, `tsa.test.ts`.
  - Requirements: R5.3, R5.5.

- [ ] V1.3 ZIP reader and writer (M)
  - STORE-only profile, limits, name grammar, local/central cross-checks, deterministic writer.
  - Acceptance: every malformed fixture from plan section 9 rows 1 to 4 yields the documented reason code without throwing an uncaught error; same inputs give byte-identical archives; archives open in 7-Zip, Windows Explorer, macOS Archive Utility and `unzip -t` (manual check, recorded).
  - Regression: memory use stays under 2x archive size on a 250 MB synthetic archive (Node test with `process.memoryUsage`).
  - Requirements: R5.2, R5.12.

- [ ] V1.4 Token and certificate verification (L)
  - Implements design 5.2 on top of `der.ts`: CMS SignedData, signedAttrs, X.509 subset, chain building, Web Crypto verify (RSA PKCS1, RSA-PSS, ECDSA with DER to raw conversion), validity at genTime, pinned roots from `trust/roots.ts` and the generator script.
  - Acceptance: all positive corpus tokens pass; every negative corpus token fails or is indeterminate with the expected code; results match `openssl ts -verify` on every corpus entry (differential script output committed); ASN.1 depth, length and indefinite-length cases rejected quickly.
  - Regression: `tsa.test.ts` unchanged.
  - Requirements: R5.7, R5.9, R5.12.
  - Known risk: DER/BER variants and EC signature encodings. Fallback is `pkijs` (D3).

- [ ] V1.5 `verifyBundle` and result model (M)
  - Pipeline from design 5.1, three axes, limitations list, injected reference time, no network.
  - Acceptance: valid bundle gives `intact_anchored`, per-item classes, `reproduced`; each tamper case gives the documented status; unanchored bundle is not `intact_anchored`; unknown rules version gives `not_reproducible`; a Tier 2 item never shows `rfc3161_verified` without its own token.
  - Regression: all V1.2 to V1.4 tests.
  - Requirements: R5.7 to R5.11.

- [ ] V1.6 CLI (S)
  - `cli/verify.ts`, `npm run verify -- <zip|dir> [--json] [--trust-root pem] [--now iso]`, build to `dist-cli/verify.mjs`. Exit codes per R5.13. Control characters stripped from printed names and notes.
  - Acceptance: exit codes tested against sample bundles; `--json` output validates against the result schema; no network calls (run with the network blocked in a test).
  - Requirements: R5.13.

## V2 Evidence model, engine, export

- [ ] V2.1 Migration `evidence_kinds_and_modes` (M)
  - SQL from plan section 7, update grants (`in_packet`), local migrate, `aws amplifygen3 local db lint`, extend `scripts/check-rls.mjs`.
  - Update `backendRepo` mapping, `repo/types.ts`, demo seed, share snapshot fields.
  - Acceptance: existing 10 E2E flows pass unchanged; new rows default to `kind = photo`, `mode = protect`; user B cannot reference user A's evidence from `claims.invoice_item_id`; old build runs against new schema (checked by running the previous commit's tests against the migrated database).
  - Regression: RLS script, existing E2E, production migration dry run on preview.
  - Blockers: production backup path (confirm), exact constraint names (check `\d evidence_items` locally and on preview).
  - Requirements: R2.4, R3.1.

- [ ] V2.2 Provenance attributes (M)
  - `src/lib/evidence/attributes.ts` per design 2, used by `EvidenceCard`, `ProofLines`, `ReportView`, `ShareView`; no change to tier label constants.
  - Acceptance: table test of all four provenance values; reported date after `genTime` flag; UI text never says "captured" for a timestamp; snapshot test for wording.
  - Regression: `ui.components.test.tsx`, `ui.screens.test.tsx`, E2E tests 4 and 5.
  - Requirements: R3.3 to R3.5.

- [ ] V2.3 Documents (M) (P1)
  - Server: MIME allow-list adds PDF and plain text; magic-byte check on the client; attachment disposition for downloads; quota (100 items, 300 MB) read through RLS; `kind` accepted.
  - UI: one "Add evidence" dialog with three methods (capture now, import existing, upload document); document list with include-in-packet toggles (default off); no inline rendering.
  - Acceptance: PDF upload round trip with SSE and checksum; `.exe` renamed `.pdf` rejected; quota error message; document never appears in a landlord share unless included; download works.
  - Regression: E2E 4, 5, 8a, 9 (purge removes documents too).
  - Requirements: R3.2, R3.6, R7.2.

- [ ] V2.4 Import-time timestamps for Tier 2 and documents (S to M) (P1, needs D2)
  - After hashing at import, request a token as for live capture; store it; never change `provenance`. UI: tier badge unchanged, extra line "this exact file existed by <time> (stamped at import)".
  - Acceptance: Tier 2 label text identical to before; a Tier 2 item with a token shows `rfc3161` timestamp status and still `Retroactive / Self-Reported EXIF`; failure to stamp does not block import.
  - Regression: `capture.test.ts`, E2E 5.
  - Requirements: R3.5.

- [ ] V2.5 Coverage checklist (M) (P1)
  - `src/lib/evidence/coverage.ts` per design 3.3, panel on the evidence and export steps, demo seed gains sample documents.
  - Acceptance: table tests for both modes; no percentage anywhere (snapshot); empty workspace shows all `missing`; threshold-dependent per-claim invoice rows.
  - Regression: demo tests (`seed.test.ts`).
  - Requirements: R3.7.

- [ ] V2.6 Engine v2 (L) (P1; P0 for reproducibility fields)
  - Freeze v1 as `runAuditV1`; add `v2/` engine, `rules/generic-2026.1.ts`, steps, assumptions, pending range, `tenancy_unknown`, basis of match, golden hashes.
  - Migrate `useAudit`, `ClaimCard`, `SummaryBar`, `ReportView`, `settlement.ts`, `itemization.ts` to v2 vocabulary.
  - Write `audit_runs` rows at export (input, result, engine_version).
  - Acceptance: all v1 test cases have v2 equivalents; property tests hold; `refundIfOnlyDocumented` and `refundIfPendingAllowed` reconcile; golden hash test fails if the frozen rules file is edited; the report contains steps and assumptions; forbidden-terms test passes.
  - Regression: v1 tests still pass untouched; demo seed audit renders every status.
  - Requirements: R4.1 to R4.10.
  - Decision D4: outcome code rename is free now because nothing is stored.

- [ ] V2.7 Bundle export (L) (P0)
  - `buildBundle.ts` in the browser: fetch files by presigned URL, recompute hashes, build manifest, anchor via `/api/timestamp`, write ZIP, download. Export screen per design 7. `report.txt` and `VERIFY.txt` generated by pure functions.
  - Acceptance: bundle verifies with the CLI and the browser verifier as `intact_anchored`, `reproduced`; offline anchor failure produces `intact_unanchored` and a visibly marked file name; hash mismatch aborts; 60-photo workspace exports without exceeding a measured memory ceiling (target under 400 MB, to be measured); demo export works with demo tokens labelled simulated and the verifier reports them as `rfc3161_unverifiable` (not as valid).
  - Regression: report print stylesheet; E2E 8a.
  - Requirements: R5.1 to R5.4, R3.8, R4.10.

- [ ] V2.8 Storage integrity check (S to M) (P1)
  - `GET /api/workspaces/:id/integrity`: HEAD each object, compare stored SHA-256 checksum to the row; surface "file missing in storage" on the evidence card and in the export screen.
  - Acceptance: deleting an object in local MinIO produces a visible warning; export refuses to include a missing file.
  - Requirements: R1.2 (defence in depth).

## V3 Product shape (P0 for V3.1 and V3.2)

- [ ] V3.1 Landing, Verify page, sample bundles (M)
  - Three entry cards, demo button kept, `/verify` route (lazy), `amplify.jsonc` routes, two static sample bundles in `public/samples/` generated by a script from real tokens (valid and tampered), `scripts/gen-sample-bundles.mjs`.
  - Enable in-app validation state for the badge (R1.4) wherever the verifier has been run.
  - Acceptance: judge can open the demo and the Verify page without login; sample valid shows `intact_anchored`; sample tampered shows `tampered` with the failing path; no network request during verification (Playwright); deep link `/verify` refresh works on the built adapter artifact.
  - Regression: smoke script, E2E 1, landing tests.
  - Requirements: R2.1 to R2.3, R2.7.

- [ ] V3.2 Dispute-first start (M)
  - `/start/dispute`, `/start/protect`, `mode` in `createProperty`, mode-aware stepper and empty states, `/property/:id/evidence` route, engine `tenancy_unknown` handling.
  - Acceptance: a new account can create a dispute workspace with deposit and move-out date only, add claims and see an assessment with the tenancy-unknown assumption; old workspaces open in protect mode; old URLs still work.
  - Regression: E2E 3, 6, 7; stepper tests.
  - Requirements: R2.4 to R2.6.

- [ ] V3.3 Consolidation (M) (P1)
  - Move `ShareStatusBar` to the report step; fold the three add-evidence entry points into one dialog; remove dead code found (check `lib/evidencePairs.ts` and unused exports with `oxlint`).
  - Acceptance: every previous capability reachable in at most the same number of clicks; no orphaned component or route.
  - Regression: UI tests and E2E 4, 5, 6, 8a.

- [ ] V3.4 Sharing: revoke and acknowledgement binding (S to M) (P1)
  - Revoke button writes `revoked` event; share route computes canonical snapshot hash (excluding presigned URLs and timestamps of the visit) and stores it in the acknowledgement event (new nullable `share_events.detail`).
  - Acceptance: revoked link returns 404 immediately; tenant view shows the hash prefix of what was acknowledged; the landlord page states identity is not verified.
  - Regression: E2E 8a and 8b; RLS script (tenant still cannot insert `acknowledged` or `opened`).
  - Requirements: R6.

## V4 Release (P0)

- [ ] V4.1 Hardening and submission (M)
  - Production smoke run (approved), CSP and headers if the platform allows (UNVERIFIED), accessibility pass on Verify and Export, README rewrite (problem, three entry points, how the verifier works and what it does not prove, local setup, CLI usage, screenshots), `docs/toolkit-proof.md` update, spec docs finalised, mojibake cleanup in specs and comments (not in the applied migration), name decision D6.
  - Acceptance: all gates pass; prod smoke green; README claims match behavior; no "Verified" claim the code cannot back; Tier labels untouched.
  - Requirements: NFR 1 to 4.

---

## Appendix: production smoke and end-to-end test plan

Principle: production gets read-only checks plus a single throwaway account that is deleted after use. Destructive checks (purge, two-user RLS, quota) run on `preview` or locally. Nothing runs without the user's approval of the target.

### A. Read-only (no account), run after every deployment

| # | Check | Pass |
|---|---|---|
| A1 | `GET /` | 200, HTML, title present |
| A2 | Deep links `/signin`, `/properties`, `/verify`, `/start/dispute`, `/start/protect`, `/property/<demo id>/baseline`, `/property/x/audit`, `/share/<43 chars>` | 200 and SPA shell (each route in `amplify.jsonc`) |
| A3 | `GET /api/health` | 200 `{ok:true}` |
| A4 | `GET /api/nope` | 404 JSON |
| A5 | `POST /api/evidence/upload-url` without token | 401 JSON |
| A6 | `GET /api/share/<malformed>` | 404 JSON, no stack |
| A7 | Response headers on API | `cache-control: no-store`, `x-content-type-options: nosniff` |
| A8 | Static asset caching | hashed assets `immutable`, `index.html` not cached |
| A9 | Demo in browser | loads without login; zero `/api` calls; all 4 steps render; console clean |
| A10 | Verify page with both sample bundles | valid shows intact and anchored; tampered shows tampered; zero network calls during verification |
| A11 | Mobile viewport 390x844 | no horizontal overflow on `/`, `/verify`, demo |
| A12 | Version stamp | footer or `/api/health` build id equals the tagged commit |

### B. Throwaway account on production (needs approval; email delivery UNVERIFIED)

| # | Check | Pass |
|---|---|---|
| B1 | Sign up, receive verification mail, sign in, reload keeps session | |
| B2 | Create protect and dispute workspaces | rows visible only to the user |
| B3 | Live capture of a small image | token granted by the relay from production compute, imprint and nonce OK, stored |
| B4 | Upload round trip | PUT with SSE and checksum succeeds; GET URL works; same URL fails after 300 s; wrong-hash PUT rejected |
| B5 | Upload a PDF, over-quota and wrong-type attempts | accepted, rejected with message |
| B6 | Add claims, view assessment, open report, print preview | totals reconcile |
| B7 | Create share link, open it in a private window, acknowledge, revoke | events correct, revoked link returns 404 |
| B8 | Export bundle, verify with CLI and Verify page | `intact_anchored`, `reproduced` |
| B9 | Per-item delete, then purge | zero rows, zero objects (S3 list), receipt shows counts |
| B10 | Cleanup | account deleted through the Amplify backend user command (needs approval) |

### C. Preview or local only (destructive or multi-user)

- Two-user RLS script (`scripts/check-rls.mjs`) including new columns.
- Full Playwright suite, 10 flows by 2 viewports.
- Quota exhaustion, object-missing integrity warning, TSA outage fallback (block the relay, expect hash-chain label and a later retry upgrade).
- Migration upgrade test: apply V2.1 on a database populated by the previous build, then run the previous build's E2E.

### D. Scheduled or periodic

- Bucket posture check script (V0.2) weekly and after any infrastructure change.
- HEAD of the oldest evidence object monthly (catches a regressing lifecycle rule).
- TSA relay canary: one token request per day from production (one hash, no user data), alert on failure. Only if TSA terms allow.

### E. Existing Playwright suite adaptation

The 10 flows use `baseURL` `http://localhost:5173` and local global setup. Add `BASE_URL` override and a `@prod-safe` tag for flow 1 only. Flows 2 to 9 stay local or preview.
