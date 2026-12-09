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
- [x] A11 Acknowledgement bound to the SHA-256 of the canonical packet content (`share_events.snapshot_sha256`, server-written). The visitor sends the digest it saw; a changed packet returns 409. Tenants still cannot insert `opened`/`acknowledged`.
- [x] A12 `scripts/prod-smoke.mjs` (read-only) and `docs/ops/prod-smoke.md`. Not yet run against production (needs a deployment of this version first).

## E. Independent verification (primary differentiator)

- [x] E1 Canonical JSON (`src/lib/verify/canonical.ts`), strict parser (duplicates, prototype keys, floats, depth).
- [x] E2 Strict STORE-only ZIP reader and deterministic writer (`zip.ts`), hostile-archive and fuzz tests.
- [x] E3 Token verification with PKI.js (`tsr.ts`): imprint over recomputed hash, CMS signature, EKU timeStamping critical and exclusive, not CA, key usage, ESS signing-certificate binding, key strength, validity at genTime, path to configured anchors only. States pass, fail, indeterminate, unsupported.
- [x] E4 OpenSSL test PKI and adversarial corpus (`scripts/gen-tsa-fixtures.mjs`), recorded `openssl ts -verify` reference (`scripts/openssl-reference.mjs`); tests require agreement (SHA-1 deliberately stricter).
- [x] E5 Demonstration authority for sample bundles and tests (`tests/support/testTsa.ts`); trust anchors carry `kind: demonstration`, reported as `rfc3161_demonstration`, never as independent evidence. OpenSSL accepts its tokens.
- [x] E6 Manifest schema (`manifest.ts`) checked against `provenance.ts` labels; `verifyBundle.ts` with three axes, limitations, no network or clock; portability test pins the import graph.
- [x] E7 Bundle assembly (`src/lib/bundle/assemble.ts`) and `VERIFY.txt` (`verifyText.ts`); a test extracts a bundle and runs every OpenSSL command in it.
- [x] E8 Browser export (`src/lib/bundle/buildBundle.ts`): fresh presigned downloads, SHA-256 re-check (mismatch stops export), audit run saved, manifest anchored when an authority is configured, otherwise named `-UNANCHORED`. The demo downloads the prebuilt sample.
- [x] E9 Public `/verify` page: three axes, problems list, items, limitations, OpenSSL steps; genuine and tampered samples (`scripts/gen-sample-bundles.ts`); zero requests during verification asserted in Vitest and Playwright; demonstration root at `/trust/`.
- [!] E10 Production trust list (`src/lib/trustAnchors.ts`) is empty and the page says so. **Blocked on A9.**

## D. Claim accountability

- [x] D1 Engine v2 (`src/lib/audit/v2`): assessments not verdicts; missing invoice is `documentation_pending`, never zero; refund range (`refundIfOnlyDocumentedCents`, `refundIfPendingAllowedCents`); explicit assumptions and calculation steps; `tenancy_unknown` (no depreciation) when lease start is missing; match basis. v1 kept, frozen, exported.
- [x] D2 `assessment-2.0.0` pinned by golden hashes; `RULES_REGISTRY` used by the Verify page. (One rules version, config carried in the input; no separate `rules/` files needed.)
- [x] D3 Claim cards, summary range, report, messages and landlord view use v2; missing documents shown on each charge; steps and assumptions expandable.
- [x] D4 `audit_runs` row (input, result, rules version, hashes, bundle id) written on export.

## C. Supporting evidence (minimal)

- [x] C1 Migration `20261209135224`: `workspaces.mode`, nullable `lease_start` for disputes, `evidence_items.kind`, `in_packet` (default off for documents), nullable `room_id` for documents, `phase 'other'`, PDF MIME, `claims.invoice_item_id`, `share_events.snapshot_sha256`. RLS script extended.
- [x] C2 Documents: PDF or image, type sniffed from bytes, 15 MB, quota 100 files / 300 MB per workspace (server), downloads as attachment, never rendered.
- [x] C3 Documents private by default; include toggle; share snapshot and bundle contain only included items.
- [x] C4 Import-time timestamps (`stamped_for = 'import'`) when an authority is configured; labels unchanged; no request at all when none is configured.

## B. Dispute-first experience

- [x] B1 Landing: Protect, Dispute, Verify; demo button unchanged.
- [x] B2 `/start/:mode`; disputes need deposit and move-out date only; steps by mode; sharing moved to the report step; `/start/:mode` and `/verify` added to `amplify.jsonc`.

## F. Focused polish and release

- [x] F1 First review pass from screenshots at 390x844 and 1280x800 (`scripts/smoke.mjs`, light and dark): claim cards show only figure-changing prompts; stale step numbers removed; Verify page states in words with colour as backup. Further polish should come from user testing.
- [x] F2 Playwright: 11 flows x 2 viewports, updated for V2 plus a new dispute flow (start, private PDF, export, local verification).
- [x] F3 README rewritten; product name ClearDeposit; Amplify app and bucket identifiers unchanged.

## Removed from scope (and why)

- Separate CLI: the browser verifier plus tested OpenSSL instructions cover independent checking.
- Evidence checklist dashboard and coverage score: replaced by per-claim missing-evidence prompts.
- Negotiation suggestions: the range and its assumptions are shown; no advice is generated.
- DEFLATE bundles, second anchor, server-side PDF: no user value at this stage.
