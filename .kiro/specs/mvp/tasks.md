# Implementation plan: handoverproof MVP

Wave 1 (done locally): 2.1, 2.2, T3, 5.1, 6.1, 9.1, plus the chain function from 6.3. Not in Wave 1: 2.3 (needs go-ahead), 5.2 EXIF, 6.2 proxy, 6.4 verify UI, and everything that needs storage (T0).

Requirement numbers refer to `requirements.md`. Each task ends with the check to run. Do not run `aws amplifygen3 deploy` until the user says so.

Wave 2 (done locally): app shell, auth, all four screens plus the report and the demo share view, Tier 1 and Tier 2 capture, ghost overlay, comparison slider, audit UI, itemization request, settlement packet, purge. Photo bytes are kept in the browser (IndexedDB) until T0 decides storage; the UI says so. Landlord links other than the demo need the server route in 11.1.
- [ ] T0. Resolve open design questions (blocking T4, T6, T9, T11)
  - Decide storage approach (MinIO dev stand-in, `bytea` fallback, or cloud-only S3) and where server-side routes run (presign, TSA proxy, landlord view, purge).
  - Pick public TSAs. A request from this machine to DigiCert and Sectigo returned granted tokens that `lib/tsa` verified; both are plain HTTP, so a proxy is needed. Rate limits and terms still to check.
  - _Requirements: 2, 5_

- [x] 1. App shell and routing
  - [x] 1.1 Add router, layout, landing page with "Try the demo" and "Sign in / Create account"
  - [x] 1.2 `lib/backend.ts` client factory (browser-safe, uses `import.meta.env.AMPLIFY_BACKEND_*`)
  - [x] 1.3 Auth pages (sign up, sign in, sign out, session on load)
  - Check: `aws amplifygen3 local run`, sign up and reload stays signed in.
  - _Requirements: 1.1, 1.5_

- [ ] 2. Database migrations (`migrations/`)
  - [x] 2.1 `workspaces`, `rooms`, `evidence_items`, `timestamp_tokens`, `hash_chain` with grants, RLS, owner policies
  - [x] 2.2 `claims`, `audit_runs`, `share_links`, `share_events`, `purge_receipts`
  - [ ] 2.3 Scripted two-user RLS check (local only). Script written in `scripts/check-rls.mjs`; not run yet because it creates two test users and needs the user's go-ahead
  - Check: `aws amplifygen3 local migration apply`, `local db lint`, RLS script prints `OK`.
  - _Requirements: 1.5, NFR 1_

- [x] 3. Audit engine (pure TypeScript). Done in Wave 1; outcome names are `approved`, `approved_reduced`, `disputed_preexisting`, `disputed_wear_and_tear`, `disputed_unitemized`
  - [x] 3.1 Types, config defaults, date-only month helper
  - [x] 3.2 Integer-cent amortization with half-up rounding
  - [x] 3.3 Outcome rules: pre-existing, itemization, wear and tear, accepted
  - [x] 3.4 Totals and reconciliation
  - [x] 3.5 Vitest suite (every outcome, rounding, boundaries, invariant over generated inputs)
  - Check: `npm test`.
  - _Requirements: 4.1 to 4.7_

- [ ] 4. Evidence storage layer (after T0)
  - [ ] 4.1 `EvidenceStore` interface and implementation chosen in T0
  - [ ] 4.2 SSE and signed URL expiry (300 s) verified
  - [ ] 4.3 Per-item delete and prefix delete
  - Check: upload, fetch via signed URL, URL fails after expiry, object reports encryption.
  - _Requirements: 5.4, 5.7_

- [ ] 5. Hashing and EXIF utilities
  - [x] 5.1 `lib/hash.ts` SHA-256 (hex) with known-vector tests
  - [x] 5.2 `lib/exif.ts` DateTimeOriginal and offset, flag logic with fixture images
  - Check: `npm test`.
  - _Requirements: 2.2, Tier 2_

- [ ] 6. RFC 3161 timestamping and hash chain (after T0)
  - [x] 6.1 DER `TimeStampReq` builder, `TimeStampResp` parser, imprint check
  - [x] 6.2 TSA proxy route (dev only: Vite proxy to DigiCert and Sectigo; a deployed build still needs a server route)
  - [ ] 6.3 `chain_hash` function with tests (done in `lib/hash.ts`); fallback path and retry upgrade in the capture flow (not done)
  - [x] 6.4 Verify action in UI (proof details on each photo: hash, proof ID, token time; in-app signature validation is out of scope)
  - Check: unit tests for DER and chain; one live token stored and verified.
  - _Requirements: 2 Tier 1_

- [x] 7. Move-in baseline UI
  - [x] 7.1 Workspace creation (lease dates, deposit)
  - [x] 7.2 Rooms and Tier 1 capture flow with provenance labels
  - [x] 7.3 Tier 2 "I already moved in" bulk import, flags, manual date entry, WhatsApp notice
  - Check: manual flow in browser, items persisted, labels exact.
  - _Requirements: 2_

- [x] 8. Ghost-overlay capture and comparison slider
  - [x] 8.1 `GhostCapture` (camera and upload), opacity slider, side-by-side toggle
  - [x] 8.2 Link move-out item to baseline, hash and timestamp it
  - [x] 8.3 `CompareSlider` with ARIA and keyboard support
  - Check: manual run on desktop and phone; keyboard operation of slider.
  - _Requirements: 3_

- [x] 9. Demo mode
  - [x] 9.1 Static seed for "Unit 4B — Move-Out Checkout Simulation" with bundled images and precomputed hashes
  - [x] 9.2 In-memory repository with the same interface as the backend repository
  - [x] 9.3 Landing page 1-click entry, no login, edits discarded on exit
  - Check: fresh browser, one click, all hero moments reachable; no network writes.
  - _Requirements: 1_

- [x] 10. Audit UI, itemization requests, settlement report
  - [x] 10.1 Claims entry and linking to evidence
  - [x] 10.2 Verdict view with reasons and evidence links
  - [x] 10.3 `lib/messages.ts` templates and "Request Itemization" (copy, mailto)
  - [x] 10.4 Printable Settlement Report with disclaimer
  - Check: demo workspace shows each outcome; print preview is clean on A4 and Letter.
  - _Requirements: 4.8 to 4.10_

- [ ] 11. Share links, landlord fallback, purge (after T0, T2)
  - [ ] 11.1 Share link create, revoke, expiry; landlord read-only view
  - [x] 11.2 Event log in UTC; derived status `Unacknowledged — Notice Sent & Logged (UTC)` with unit test of exact string
  - [x] 11.3 Purge control (demo and backend repositories; S3 deletion waits on T0) with typed confirmation and receipt
  - Check: simulated ignored link shows the status; purge leaves zero objects and rows.
  - _Requirements: 5_

- [ ] 12. Hardening and submission
  - [ ] 12.1 CSP and security headers, no analytics, dependency audit
  - [ ] 12.2 Accessibility pass (keyboard, contrast, labels)
  - [ ] 12.3 `npm run build`, `tsc --noEmit`, `npm test` clean
  - [ ] 12.4 README update, final branding
  - [ ] 12.5 With explicit user approval: create the GitHub remote, then `deploy` to `preview`, check, and only then consider `production`
  - _Requirements: NFR_

## Suggested order

T3 and T5 (no dependencies) → T0 → T2 → T1 → T4 and T6 → T7 → T8 → T9 → T10 → T11 → T12.
