# Requirements: ClearDeposit V2 (approved 2026-12-09)

Extends `.kiro/specs/mvp/requirements.md`. Where a V2 requirement conflicts with an MVP requirement, the V2 requirement wins once approved, and the MVP text is updated in the same commit. Conflicts are listed at the end.

Product statement: a tenant-first record of rental evidence, with transparent arithmetic and a bundle anyone can verify without trusting ClearDeposit. The product gives arithmetic and evidence summaries. It is not legal advice and it does not predict outcomes.

## Glossary

- **Evidence item**: one file (photo or document) with a SHA-256 hash.
- **Acquisition**: how the file reached ClearDeposit: `in_app_capture`, `imported_file`, `uploaded_document`.
- **Content integrity**: the SHA-256 and size of the exact bytes.
- **Timestamp status**: what external or internal time evidence exists for the hash: `rfc3161`, `hash_chain`, `none`, `pending`. Says nothing about when the file was created.
- **Reported capture date**: the date the tenant, the device clock or the file's metadata claims, with its source: `device_clock`, `exif`, `manual`, `document_date`, `unknown`.
- **Acknowledgement**: a record that someone opened or acknowledged a shared packet through a link. Identity is not verified.
- **Bundle**: the portable ZIP defined in design section 4.
- **Anchor**: the RFC 3161 token over the canonical manifest bytes.
- **Assessment**: the deterministic evidence assessment of one claim (replaces "verdict").
- **Rules version**: the identifier of a frozen calculation rule set and its configuration.

## R1 Production stabilization

1. WHEN the work begins THEN the repository SHALL contain a commit (and a local tag) that matches the code deployed to production, with the deployment IDs in the tag message. No remote SHALL be created.
2. The production evidence bucket SHALL have no lifecycle rule that expires or transitions committed evidence objects. Any expiry rule SHALL apply only to a reserved temporary prefix that currently holds no objects. Retention rules SHALL be documented in `docs/ops/s3-retention.md` with the exact JSON applied.
3. The system SHALL NOT state or imply that a notice or packet was delivered, received or read by a named person unless tenant-supplied delivery evidence is attached and labelled as tenant-supplied. User-facing text for share events SHALL be: link created; link shared by tenant (self-logged); link opened (visitor not identified); receipt acknowledged through the link (identity not verified); link revoked.
4. The label `Verified SHA-256 + TSA` SHALL NOT be shown for an item unless the verifier has validated that item's token signature and certificate chain in the current session. Otherwise the badge text SHALL read `SHA-256 + RFC 3161 token (not validated in app)`.
5. A production smoke and end-to-end test plan SHALL exist in `docs/ops/prod-smoke.md`, with a read-only script and the list of checks that need a throwaway account, and SHALL be run before each deployment that the user approves.
6. `/api/timestamp` SHALL require an authenticated user and SHALL rate-limit by user and by a client address that a caller cannot spoof.

## R2 Three entry points

1. The landing page SHALL present Protect (moving in), Dispute (challenging deductions) and Verify (checking a bundle), and SHALL keep the one-click demo button visible without login.
2. The demo workspace "Unit 4B - Move-Out Checkout Simulation" SHALL remain reachable at its current URL with no login and no server writes. Demo data SHALL stay static and in-browser.
3. `/verify` SHALL be public. It SHALL verify a dropped bundle entirely in the browser and make no network request while verifying. It SHALL offer a valid sample bundle and a tampered sample bundle served as static assets.
4. A dispute workspace SHALL be creatable with only a deposit amount and a move-out date. Lease start and a move-in baseline SHALL be optional.
5. WHEN lease start is unknown THEN depreciation SHALL NOT be applied, and the assessment SHALL state "tenancy length unknown; depreciation not applied".
6. Existing URLs (`/property/:id/baseline`, `move-out`, `audit`, `report`) SHALL keep working. Existing workspaces SHALL open in protect mode.
7. Every route SHALL be listed in `amplify.jsonc` `routes` and covered by the production smoke deep-link check.

## R3 Evidence and provenance

1. An evidence item SHALL have a `kind`: `photo`, `agreement`, `receipt`, `invoice`, `deduction_statement`, `correspondence`, `inspection_report`, `other_document`.
2. Documents SHALL be accepted as PDF or plain text, up to 15 MB each, within a per-workspace quota of 100 items and 300 MB. Documents SHALL be downloadable but not rendered inline. Their dates SHALL be entered by the tenant and labelled as self-reported.
3. The system SHALL keep acquisition method, content integrity, timestamp status, reported capture date and acknowledgement as separate attributes, shown separately in the UI, the report and the manifest. No UI string SHALL merge them into a single verdict.
4. The system SHALL NOT claim that an RFC 3161 timestamp proves when a photograph was taken, where it was taken, or that it is unedited. Timestamp text SHALL read "this exact file existed by <time>".
5. Tier labels SHALL come only from `src/lib/provenance.ts`. Tier 2 items SHALL keep the label `Retroactive / Self-Reported EXIF` (or the manual-date constant) regardless of any timestamp attribute they carry.
6. Documents SHALL NOT be included in landlord shares or exports until the tenant ticks "include in packet". The export screen SHALL list every file that will be included.
7. Missing evidence SHALL be shown in context, on the claim it affects (for example "no invoice for this charge"). There SHALL be no separate checklist dashboard, percentage, score or likelihood of recovery.
8. WHEN the user exports THEN the screen SHALL warn that original files keep their embedded metadata (for example GPS and device), because changing it would change the hash.

## R4 Claim accountability

1. The engine SHALL remain pure TypeScript with integer cents, no clock, randomness, network or I/O, and SHALL be covered by `vitest` tests. A change to a rule SHALL change a test in the same commit.
2. Engine v2 SHALL produce for each claim one status (`documented`, `documentation_pending`, `contradicted_by_move_in_evidence`, `not_supported_by_age_assumption`) plus flags such as `age_reduction_applied`. Each assessment SHALL list: supporting evidence ids with their provenance labels, missing documentation, assumptions applied, and the calculation steps with inputs and outputs in cents.
3. A charge at or above the itemization threshold without a matching invoice SHALL be reported as `documentation_pending` and counted in a separate pending amount, not as zero.
4. Totals SHALL include `refundIfOnlyDocumentedCents` and `refundIfPendingAllowedCents`, and the report SHALL show both as a range.
5. A match between a claim and move-in evidence SHALL state its basis: `linked_item` (the tenant linked a specific photo) or `room_tag_match` (same room and tag text), and the evidence tier of the matched items.
6. Assumptions (useful-life table, itemization threshold, depreciation on or off) SHALL be explicit inputs, shown in the report, and changeable by the user. The result SHALL include the full configuration and `rulesVersion`.
7. `runAudit` v1 SHALL remain exported and unchanged so that results produced under it can be reproduced. A saved v2 result SHALL name its rules version and carry SHA-256 hashes of its canonical input.
8. The report SHALL NOT use the words "verdict", "approved" or "denied" for assessments, and SHALL repeat that it is arithmetic over supplied evidence and not legal advice.
9. The system SHALL NOT include a jurisdiction rules engine, AI scoring or a guarantee of recovery.
10. WHEN the user exports a bundle THEN the system SHALL write an `audit_runs` row with the same canonical input and result that went into the bundle.

## R5 Evidence bundle and verification

### Bundle

1. The system SHALL build a ZIP containing: original evidence files, `manifest.json` in canonical form, `manifest.tsr`, per-item `.tsr` files where they exist, `audit/input.json`, `audit/result.json`, `report.txt` and `VERIFY.txt`.
2. The ZIP SHALL use method STORE only, fixed entry timestamps, sorted entry order and the name grammar in design 4.2, so the same inputs yield the same bytes (apart from the anchor token).
3. The manifest SHALL list every other file with path, size and SHA-256, and SHALL carry, for each item, the four separate attributes. It SHALL carry the hash chain rows and tip, the rules version and the SHA-256 of the audit input and result.
4. WHEN the anchor request fails THEN the bundle SHALL still be producible but SHALL be marked unanchored in the UI and in the file name, and SHALL NOT be presented as final.

### Verification library

5. One TypeScript library SHALL be used by the browser Verify page and the CLI. It SHALL NOT import React, the DOM, Node-only modules or the database client, and SHALL be type-checked under a configuration that exposes neither the DOM nor Node types.
6. The verifier SHALL NOT depend on the ClearDeposit database, server or network.
7. The verifier SHALL check: archive structure and limits; path rules; that no unlisted file is present; each file hash and size; the manifest is byte-identical to its canonical form; the anchor token (granted status, message imprint equals SHA-256 of the manifest bytes, CMS signature, signer certificate profile, chain to a pinned root, certificate validity at `genTime`); each per-item token the same way; the hash chain; and reproduction of the audit result under the named rules version.
8. The result SHALL have three independent axes: bundle integrity, per-item time evidence, calculation reproducibility. Each check SHALL be `pass`, `fail`, `indeterminate` or `not_applicable` with a reason code and text.
9. Missing, malformed or unsupported timestamp material SHALL yield `indeterminate` or `fail`, never `pass`.
10. The result SHALL distinguish for each item: externally timestamped and verified; externally timestamped but unverifiable (for example unknown root); hash-chain only; self-reported; none.
11. Every result SHALL list limitations: revocation not checked; trust list version and date; a timestamp does not prove capture date or place.
12. The verifier SHALL reject, without crashing or unbounded memory: path traversal, absolute and drive-letter names, duplicate and case-colliding names, oversized archives and entries, over 1,000 entries, local/central header mismatch, ZIP64, encryption, data descriptors, overlapping entries, trailing data, forged tokens, modified manifests, missing files, unknown roots and malformed ASN.1.
13. (Removed from V2 scope: no separate CLI. The library stays portable so one can be added later.) Each check SHALL report pass, fail, indeterminate, unsupported or not applicable.
14. `VERIFY.txt` SHALL give manual `openssl ts -verify` steps that do not rely on ClearDeposit software.

## R6 Sharing and acknowledgement

1. The tenant SHALL be able to revoke a share link from the UI.
2. WHEN a landlord acknowledges THEN the event SHALL store the SHA-256 of the canonical packet snapshot shown at that moment.
3. The share page and tenant status SHALL use the wording in R1.3 and SHALL NOT identify a person.

## R8 Timestamp providers

1. The time-stamping authority SHALL be configured by the operator (`TSA_UPSTREAMS`); there SHALL be no built-in default.
2. A provider SHALL be configured only when its terms permit automated evidence timestamping. Investigation and status: `docs/ops/tsa-terms.md`.
3. WHEN no provider is configured or it fails THEN capture SHALL fall back to the labelled hash chain, and nothing SHALL be labelled externally timestamped.
4. A provider's requested minimum interval SHALL be honoured.
5. The verifier SHALL trust only configured roots. Sample bundles SHALL use a clearly labelled demonstration authority whose results are never shown as independent evidence.

## R7 Free tier and privacy

1. V2 SHALL NOT add an AWS service, function, queue, database or domain.
2. The per-workspace quota in R3.2 SHALL be enforced on the server.
3. Bundles SHALL be built in the browser and never stored on the server.
4. No analytics SHALL receive evidence, hashes or bundle contents.

## Non-functional

1. `npm run typecheck`, server typecheck, `npm test`, `npm run lint` and `npm run build:adapter` SHALL pass before each commit.
2. All money is integer cents. All timestamps are UTC.
3. Verifier performance: a 100 MB bundle with 60 items verifies in under 10 seconds in a current desktop browser and under 5 seconds in Node 22 (target, to be measured).
4. Accessibility: the Verify page and export screen are keyboard operable; result states are conveyed by text, not colour alone.

## Out of scope

AI chatbots, AI damage detection, blockchain, payments or escrow, marketplaces, subscription billing, native apps, e-signatures, DKIM or email-header verification, OCR of invoices, jurisdiction rule packs, additional AWS services.

## Conflicts with MVP text (need your approval)

| MVP text | V2 change |
|---|---|
| Req 5.3: status SHALL read exactly `Unacknowledged - Notice Sent & Logged (UTC)` | R1.3 and decision D1 |
| Req 2 Tier 1 and the `Verified SHA-256 + TSA` badge text in `provenance.ts` | R1.4 |
| Req 4.2 outcome names and "verdicts" | R4.2, R4.8 |
| Req 4.5 unitemized charges excluded from allowed total | R4.3: pending, shown as a range |
| Design: "chain validation not performed in-app" | Superseded by the verifier. In-app display still says not validated until the verifier has run |
| Design open question 3 (TSA terms) | Remains open |
| Hackathon rule 4 (Tier 1 defined by token) | Decision D2 if Tier 2 imports are timestamped at import time |
