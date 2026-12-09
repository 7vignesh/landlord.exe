# Implementation plan: ClearDeposit V2 (frozen scope)

Scope frozen on 2026-12-09 with decisions D1 to D6 approved (see `plan.md`, "Approved decisions"). Requirement numbers refer to `requirements.md`. Every batch ends with: `npm run typecheck`, `npx tsc --noEmit -p tsconfig.server.json`, `npm test`, `npm run lint`. No `aws amplifygen3 deploy`, no production AWS mutation and no push without separate approval.

Status legend: [x] done and tested, [~] partly done (see note), [ ] not started, [!] blocked (see note).

## A. Stabilize

- [x] A1 Git checkpoint. `.gitattributes` (`* text=auto eol=lf`), adapter and server-entry fixes committed (`cdba206`), local tag `prod-2026-12-08` (deployments `wscb1theg6`, `aomk5smc8v`). `npm run build:adapter` and `node scripts/verify-adapter-boot.mjs` pass.
- [x] A2 Read-only AWS inspection (`docs/ops/s3-retention.md`). Found: lifecycle rule `expire-evidence-after-30-days` on the whole bucket; CORS allows `*.amplifyapp.com` but production is `handoverproof.amplify.app`. Encryption, public-access block, TLS-only policy, ownership OK. Bucket empty. No preview backend.
- [!] A3 Retention and CORS correction. Prepared `ops/s3/lifecycle.json`, `ops/s3/cors.json`, apply commands, and `scripts/check-bucket-posture.mjs` (read-only; currently FAILS on both findings). **Blocked: applying needs separate approval (production mutation).**
- [x] A4 Sharing wording (D1). `src/lib/share.ts` states: link created, shared by tenant (self-logged), opened (visitor not identified), acknowledged through the link (identity not verified), revoked. Landlord page says acknowledging records viewing only. Tests assert that no label claims delivery or identity.
- [x] A5 "Verified" removed from badges until a bundle is verified (`SHA-256 + RFC 3161 token`). Provenance explanation says a token shows existence by a time, not capture time or place.
- [x] A6 Share-link revocation (UI with confirmation, demo and backend repositories, new link afterwards).
- [x] A7 `/api/timestamp` requires a signed-in user (validated by the backend, cached 60 s by token hash), per-user (40/min) and per-address (120/min) limits; client address taken from the proxy-appended end of `X-Forwarded-For` (`TRUSTED_PROXY_HOPS`).
- [x] A8 Provider configurable (`TSA_UPSTREAMS`), no built-in default, per-provider minimum interval, `/api/health` reports `timestamping`. Terms investigation: `docs/ops/tsa-terms.md`.
- [!] A9 Provider permission. **Blocked (external):** neither DigiCert nor Sectigo documents general evidence timestamping; permission must be asked for in writing. Product falls back to the labelled hash chain until a provider is configured.
- [x] A10 Production route check (GET only): all existing SPA routes return the shell; `/verify` 404s today (new routes must be added to `amplify.jsonc`).
- [ ] A11 Bind acknowledgement to a packet snapshot digest (`share_events.snapshot_sha256`, computed server-side over the canonical snapshot). Needs migration (B1).
- [ ] A12 Production smoke script `scripts/prod-smoke.mjs` (read-only) and `docs/ops/prod-smoke.md`.

## E. Independent verification (primary differentiator)

- [x] E1 Canonical JSON (`src/lib/verify/canonical.ts`), strict parser (duplicates, prototype keys, floats, depth).
- [x] E2 Strict STORE-only ZIP reader and deterministic writer (`zip.ts`), hostile-archive and fuzz tests.
- [x] E3 Token verification with PKI.js (`tsr.ts`): imprint over recomputed hash, CMS signature, EKU timeStamping critical and exclusive, not CA, key usage, ESS signing-certificate binding, key strength, validity at genTime, path to configured anchors only. States pass, fail, indeterminate, unsupported.
- [x] E4 OpenSSL test PKI and adversarial corpus (`scripts/gen-tsa-fixtures.mjs`), recorded `openssl ts -verify` reference (`scripts/openssl-reference.mjs`); tests require agreement (SHA-1 deliberately stricter).
- [x] E5 Demonstration authority for sample bundles and tests (`tests/support/testTsa.ts`); trust anchors carry `kind: demonstration`, reported as `rfc3161_demonstration`, never as independent evidence. OpenSSL accepts its tokens.
- [x] E6 Manifest schema (`manifest.ts`) checked against `provenance.ts` labels; `verifyBundle.ts` with three axes, limitations, no network or clock; portability test pins the import graph.
- [x] E7 Bundle assembly (`src/lib/bundle/assemble.ts`) and `VERIFY.txt` (`verifyText.ts`); a test extracts a bundle and runs every OpenSSL command in it.
- [ ] E8 Browser export from a workspace (`buildBundle.ts`): presigned downloads, hash re-check, audit run saved, anchor via relay, download.
- [ ] E9 Public `/verify` page, local-only processing (no network during verification, Playwright-asserted), sample valid and tampered bundles, demonstration root published at `/trust/`.
- [ ] E10 Production trust list: real roots only after a provider is permitted (A9). Until then the production list is empty and the page says so.

## D. Claim accountability

- [ ] D1 Engine v2 (`src/lib/audit/v2`): assessments not verdicts; missing invoice is `documentation_pending`, never zero; refund range (`refundIfOnlyDocumentedCents`, `refundIfPendingAllowedCents`); explicit assumptions and calculation steps; `tenancy_unknown` (no depreciation) when lease start is missing; match basis. v1 kept, frozen, exported.
- [ ] D2 Frozen rule sets (`rules/`), golden-hash tests, rules registry used by the verifier.
- [ ] D3 UI and report switched to v2 vocabulary; range shown with its assumptions; contextual "missing for this claim" prompts.
- [ ] D4 Persist audit runs (input, result, rules version) when a bundle is exported.

## C. Supporting evidence (minimal)

- [ ] C1 Migration: `workspaces.mode`, nullable `lease_start` for disputes, `evidence_items.kind`, `in_packet` (default off for documents), nullable `room_id` for documents, `phase 'other'`, PDF MIME, `claims.invoice_item_id`, `share_events.snapshot_sha256`. RLS script extended.
- [ ] C2 Upload a PDF or image as a document with a kind; magic-byte check; per-workspace quota; downloads as attachment; never inline.
- [ ] C3 Documents excluded from sharing and export unless included.
- [ ] C4 Import-time timestamps for retroactive photos and documents (D2), when a provider is configured; label unchanged.

## B. Dispute-first experience

- [ ] B1 Landing: Protect, Dispute, Verify; demo button unchanged.
- [ ] B2 Start a dispute with deposit and move-out date only; mode-aware steps; existing URLs keep working; new routes added to `amplify.jsonc`.

## F. Focused polish and release

- [ ] F1 One review pass over landing, mobile capture, claim review, report, verify results, empty/loading/error states, accessibility (390x844 and desktop).
- [ ] F2 Playwright suite updated and run locally (needs Docker and the local stack).
- [ ] F3 README and naming (ClearDeposit; infrastructure identifiers unchanged).

## Removed from scope (and why)

- Separate CLI: the browser verifier plus tested OpenSSL instructions cover independent checking.
- Evidence checklist dashboard and coverage score: replaced by per-claim missing-evidence prompts.
- Negotiation suggestions: the range and its assumptions are shown; no advice is generated.
- DEFLATE bundles, second anchor, server-side PDF: no user value at this stage.
