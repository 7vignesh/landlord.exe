# Design: ClearDeposit V2 (approved)

Read with `requirements.md`. Implementation notes that supersede the draft:

- Token verification uses PKI.js (decision D3), not a hand-written CMS verifier (section 5.2 lists the checks; `src/lib/verify/tsr.ts` implements them on top of PKI.js).
- There is no CLI and no coverage checklist. `cli/`, `coverage.ts` and `tsconfig.verify.json` are not built; a portability test (`src/lib/verify/portability.test.ts`) pins the verifier's import graph instead.
- Axis A values are `verified_anchored`, `verified_unanchored`, `failed`, `indeterminate`. Token checks add an `unsupported` state. Time evidence adds `rfc3161_demonstration` and `rfc3161_invalid`.
- `VERIFY.txt` is stored as `verify.txt` (the archive name grammar is lowercase).
- Sample bundles are signed by a demonstration authority (`tests/fixtures/tsr/demo-*`) whose key is public; its root is trusted only as `kind: demonstration`.

## 1. Module layout

```
src/lib/verify/            pure verifier. No React, DOM, Node-only or backend imports.
  canonical.ts             canonical JSON (integers only)
  zip.ts                   strict STORE-only reader and writer
  manifest.ts              manifest types, validation, builders
  tsr/                     CMS SignedData + X.509 checks (uses ../tsa/der.ts)
  trust/roots.ts           pinned time-stamping roots (generated file, see 6.2)
  verifyBundle.ts          orchestration, result model
  index.ts
src/lib/evidence/          attributes.ts (derive the four provenance attributes), coverage.ts
src/lib/audit/             engine.ts (v1, frozen), v2/ (assessment engine), rules/ (frozen configs)
src/lib/bundle/            buildBundle.ts (browser; uses repo, api, verify/zip, verify/manifest)
cli/verify.ts              thin Node wrapper, built to dist-cli/verify.mjs
tsconfig.verify.json       include src/lib/verify; lib ES2022 only; types []; fails the build on any DOM or Node type
```

`src/lib/tsa/der.ts` is reused by the verifier. To keep the verifier free of DOM and Node types, `der.ts`, `bytes.ts` and `hash.ts` are moved under (or re-exported from) a platform-neutral folder; they already use only `Uint8Array`, `TextDecoder` and `crypto.subtle`.

Both builds (Vite SPA, CLI via `vite build --ssr cli/verify.ts` like the server bundle) consume the same source. No monorepo, no npm publishing.

## 2. Provenance as independent attributes

`src/lib/evidence/attributes.ts` derives, from an `EvidenceView` (and, for acknowledgement, the share events), a record with five separate fields. No field is computed from another.

```ts
interface EvidenceAttributes {
  acquisition: 'in_app_capture' | 'imported_file' | 'uploaded_document'
  integrity: { sha256: string; bytes: number }           // verifiable from the file alone
  timestamp:
    | { status: 'rfc3161'; genTimeUtc: string; authority: string; at: 'capture' | 'import' | 'retry' }
    | { status: 'hash_chain'; seq: number; chainHash: string }
    | { status: 'pending' } | { status: 'none' }
  reportedDate: { value: string; source: 'device_clock' | 'exif' | 'manual' | 'document_date' | 'unknown'; flags: string[] }
  tier: 1 | 2 | null                                     // from provenance.ts, unchanged
}
// acknowledgement is per share packet, not per item:
interface PacketAcknowledgement { events: ShareEvent[]; snapshotSha256?: string; label: string }
```

Derivation from today's columns (no data migration):

| provenance | acquisition | reportedDate.source | timestamp |
|---|---|---|---|
| `live_tsa` | in_app_capture | device_clock | rfc3161 (at capture) |
| `live_chain` | in_app_capture | device_clock | hash_chain, or rfc3161 (at retry) once upgraded |
| `retro_exif` | imported_file | exif | none, or rfc3161 (at import) if D2 accepted |
| `retro_manual` | imported_file or uploaded_document | manual / document_date | same as above |

Display rules: the tier label from `provenance.ts` stays as a single badge. Timestamp text is always "this exact file existed by <genTime>" (never "taken at"). Reported date is always prefixed "reported". A reported EXIF or device date later than `genTime` raises flag `reported_after_timestamp`.

Hash-chain items are upgraded by a client-triggered retry (the schema already has `pending` and `attempts`): request a token for the stored hash, verify imprint, insert or update `timestamp_tokens`, status `ok`. The label `Live Capture (hash-chain)` does not change; the timestamp attribute does, with `at: 'retry'` and a later genTime. The upgrade never rewrites `provenance`, which is immutable by grant.

## 3. Engine v2

### 3.1 Versioning

- `src/lib/audit/engine.ts` (v1, `1.0.0`) is frozen. Exported as `runAuditV1`. Existing exports stay as aliases until the UI migrates.
- `src/lib/audit/v2/engine.ts` exports `runAssessment(input): AssessmentResult`, `ENGINE_VERSION = '2.0.0'`.
- `src/lib/audit/rules/generic-2026.1.ts` is a frozen `RulesConfig` (itemization threshold, useful-life table, depreciation switch). `rulesVersion` is `"generic-2026.1"`. A change to numbers creates a new file, never edits this one. A golden test hashes the result of fixed inputs under each frozen version and fails if the hash changes.
- The app config today (`APP_AUDIT_CONFIG`, threshold 100,000) becomes an explicit named rules file so the exported bundle names what it used.

### 3.2 Input and output

```ts
interface AssessmentInput {
  schema: 'cleardeposit.audit-input/1'
  rulesVersion: string
  config: RulesConfig                      // echoed in full, not just referenced
  lease: { startISO?: string; endISO: string; depositCents: number }   // startISO optional (dispute mode)
  claims: Claim[]                          // as v1 plus invoiceItemId?, statementItemId?
  evidence: { id: string; kind: EvidenceKind; roomId?: string; phase: Phase; tags: string[]; tier: 1|2|null;
              timestampStatus: 'rfc3161'|'hash_chain'|'none'|'pending'; sha256: string }[]
}
interface ClaimAssessment {
  claimId: string
  status: 'documented' | 'documentation_pending' | 'contradicted_by_move_in_evidence' | 'not_supported_by_age_assumption'
  flags: ('age_reduction_applied' | 'fully_depreciated' | 'tenancy_unknown' | 'self_reported_baseline' | 'invoice_total_mismatch' | ...)[]
  claimedCents: number
  supportedCents: number        // amount the evidence and stated assumptions support
  pendingCents: number          // awaiting documentation
  disputedCents: number         // claimed - supported - pending
  supportingEvidence: { id: string; role: 'move_in' | 'invoice' | 'statement'; tier: 1|2|null; basis: 'linked_item'|'room_tag_match' }[]
  missingDocumentation: ('invoice_reference'|'invoice_total'|'invoice_document'|'move_in_evidence')[]
  assumptions: string[]         // plain-language, one per applied assumption
  steps: { label: string; formula: string; inputs: Record<string, number|string>; resultCents: number }[]
}
interface AssessmentTotals {
  depositCents; claimedCents; supportedCents; pendingCents; disputedCents
  refundIfOnlyDocumentedCents: number       // deposit - supported
  refundIfPendingAllowedCents: number       // deposit - supported - pending
}
```

Status mapping from v1 for reference (never persisted, so no data conversion):

| v1 outcome | v2 |
|---|---|
| `approved`, `approved_reduced` | `documented` (+ `age_reduction_applied` when reduced) |
| `disputed_preexisting` | `contradicted_by_move_in_evidence` (+ `self_reported_baseline` if all matches are Tier 2) |
| `disputed_wear_and_tear` | `not_supported_by_age_assumption` (supported 0, flag `fully_depreciated`, assumption text names the useful life used) |
| `disputed_unitemized` | `documentation_pending` |

Evaluation order stays: (1) pre-existing match, (2) age reduction, (3) documentation. The order is recorded in `steps`. Money stays integer cents, depreciation formula unchanged: `floor((2*cost*remaining + life) / (2*life))`.

Rules for dispute mode:
- `lease.startISO` missing: skip step 2, add flag `tenancy_unknown` and the assumption text "Tenancy length unknown; depreciation not applied."
- No move-in evidence at all: step 1 yields no match; `missingDocumentation` includes `move_in_evidence` for claims that name a defect.
- Invoice satisfied when `invoiceTotalCents === amountCents` and `invoiceRef` present; an attached invoice document (`invoiceItemId`) adds `invoice_document` to supporting evidence but the amounts remain tenant-entered. The engine never reads PDF contents.

### 3.3 Coverage checklist

`assessCoverage(workspace): CoverageItem[]`, pure.

```ts
interface CoverageItem { id: string; label: string; status: 'present'|'missing'|'not_applicable';
                         satisfiedBy: string[]; why: string; perClaimId?: string; perRoomId?: string }
```

Protect mode items: rental agreement; deposit payment receipt; per-room move-in photos (one item per room); per-room move-out photos; landlord deduction statement (only after claims exist); correspondence log.
Dispute mode items: rental agreement; deposit payment receipt; move-in condition record (any `phase = move_in` photos or `inspection_report`); move-out photos; landlord deduction statement; per-claim invoice or receipt (only for claims at or above the threshold); correspondence log; per-claim linked photo (only for claims that name a defect).
UI shows "5 of 8 documents present". There is no percentage anywhere, no ordering by importance, no outcome language.

## 4. Bundle format

### 4.1 Layout

```
manifest.json
manifest.tsr
evidence/<itemId>.<ext>        ext from the allowed MIME map: jpg png webp heic pdf txt
timestamps/<itemId>.tsr
audit/input.json
audit/result.json
report.txt
VERIFY.txt
```

`manifest.json`, `manifest.tsr` and `VERIFY.txt` are the only names a verifier may expect without a manifest entry. `VERIFY.txt` is listed in the manifest too, so only `manifest.json` and `manifest.tsr` are unlisted by design. Any other unlisted entry is a failure.

### 4.2 Archive rules (the "ClearDeposit bundle profile")

- Local file header method 0 (STORE), general-purpose flags 0 (no encryption, no data descriptor, no UTF-8 flag needed because names are ASCII), DOS time and date fixed to 1980-01-01 00:00:00.
- Central directory only is trusted for sizes and offsets; every local header is cross-checked (name, sizes, CRC-32). Entries must not overlap and must lie before the central directory. No ZIP64, no archive comment beyond 0 bytes, no trailing bytes after the end-of-central-directory record.
- Entry name grammar: `^[a-z0-9][a-z0-9._-]{0,63}(/[a-z0-9][a-z0-9._-]{0,63}){0,2}$`, total length at most 200. No `..` segment, no `//`, no leading `/`, no backslash, no colon, no uppercase. Names are compared after lowercase folding for duplicates (the grammar already forbids uppercase, so a collision can only come from a malformed archive).
- Limits (configurable, defaults): 1,000 entries, 250 MB total uncompressed, 30 MB per entry, 2 MB manifest and audit files, 64 KB per `.tsr`.
- Writer: streams entries in sorted name order; CRC-32 computed while reading each file. Compatible with every unzip tool.

### 4.3 Canonical form

Canonical JSON: UTF-8, no whitespace, object keys sorted by UTF-16 code unit order, arrays in the given order (builders sort by id), strings escaped as `JSON.stringify` does, numbers are non-negative or negative safe integers only (money in cents, sizes in bytes, times as ISO-8601 strings). Floats, `NaN`, duplicate keys and the keys `__proto__`, `constructor`, `prototype` are rejected. This is the integer-only subset of RFC 8785, so the output is identical to a JCS implementation for valid inputs.

The stored `manifest.json` bytes ARE the canonical form. The verifier parses the bytes and re-serializes; any difference is `manifest_not_canonical`. This removes any need to agree on a canonicalization step outside the file.

### 4.4 Manifest schema (v1)

```jsonc
{
  "schema": "cleardeposit.bundle/1",
  "bundleId": "uuid",
  "createdAtUtc": "2026-12-20T10:00:00Z",       // informational; the anchor time is authoritative
  "generator": { "name": "ClearDeposit", "version": "x.y.z" },
  "workspace": { "mode": "dispute", "label": "...", "depositCents": 240000,
                 "leaseStart": "2023-09-01" | null, "moveOut": "2025-09-01" },
  "files": [ { "path": "audit/input.json", "role": "audit_input", "sha256": "...", "bytes": 1234 }, ... ],
  "evidence": [ {
      "id": "uuid", "path": "evidence/<id>.jpg", "kind": "photo", "mime": "image/jpeg",
      "sha256": "...", "bytes": 1234,
      "acquisition": "in_app_capture",
      "tier": 1, "tierLabel": "Live Capture (RFC 3161 timestamped)",    // text from provenance.ts, copied verbatim
      "timestamp": { "status": "rfc3161", "tokenPath": "timestamps/<id>.tsr", "tokenSha256": "...",
                     "claimedGenTimeUtc": "...", "at": "capture" },
      "reportedDate": { "value": "...", "source": "device_clock", "flags": [] },
      "roomId": "uuid" | null, "phase": "move_in", "linkedBaselineId": "uuid" | null,
      "tags": [], "note": "...", "inPacket": true } ],
  "hashChain": { "rows": [ { "seq": 1, "itemSha256": "...", "capturedAtUtc": "...", "prevHash": "...", "chainHash": "..." } ],
                 "tipHash": "..." },
  "audit": { "rulesVersion": "generic-2026.1", "engineVersion": "2.0.0",
             "inputPath": "audit/input.json", "resultPath": "audit/result.json" },
  "sharing": { "events": [ { "kind": "link_shared_by_tenant", "atUtc": "..." } ],
               "note": "Events are recorded by the ClearDeposit service. They are not independently verifiable." },
  "limitations": [ "A timestamp shows a file existed by that time. It does not show when or where a photo was taken.", ... ]
}
```

`claimedGenTimeUtc` is advisory. The verifier takes the time from the token, and reports a mismatch as a failure.

### 4.5 What the anchor does and does not do

| Question | Answer |
|---|---|
| Can someone swap a file and its manifest hash after export? | Detected if the manifest bytes change, because `manifest.tsr` commits to them. For items with their own token, also detected by the token's imprint |
| Can someone delete an item and its manifest line? | Detected (manifest changed) |
| Can someone edit a reported date, tag or note? | Detected |
| Can the tenant export fabricated files? | Not prevented. The anchor only fixes the bundle in time |
| Does an anchor on a hash-chain-only or Tier 2 item prove when it was created? | No. It proves "no later than the anchor time". The result shows this as `hash_chain_only` or `self_reported` with the bound |
| Is the bundle signed by the tenant? | No. No key management, no identity claim |
| What if the token request failed? | Bundle is marked unanchored. Verifier result: `intact_unanchored`, exit code 2 |

Order of operations at export: collect files from storage via presigned GETs; recompute each SHA-256 in the browser and compare to the stored value (mismatch aborts export with a clear message); build manifest; canonicalize; request the anchor via `/api/timestamp`; verify imprint and nonce as capture does today; write ZIP.

## 5. Verification

### 5.1 Pipeline

1. Read ZIP under limits and name grammar. Failure: `malformed_archive` (fail) with reason code.
2. Locate `manifest.json` and `manifest.tsr`. Missing manifest: `fail`. Missing anchor: Axis A becomes `intact_unanchored` at best.
3. Parse manifest strictly (canonical check, schema, uniqueness of ids and paths).
4. Compare the file set to the manifest: missing file, extra file, size and SHA-256 mismatch. Each is a `fail` with the path.
5. Anchor: parse TimeStampResp, status granted, imprint algorithm SHA-256, imprint equals SHA-256(manifest bytes).
6. For each token (anchor and per item): CMS verification (5.2).
7. Hash chain: `verifyChain` over `hashChain.rows`; each chain row's `itemSha256` equals the item's hash; `tipHash` equals the last row. Failures are `fail` with the first broken `seq`.
8. Consistency: manifest `claimedGenTimeUtc` equals the token's genTime; reported date after `genTime` flagged; Tier 2 item must not claim `rfc3161` unless it carries a token with `at: 'import'` (rule 4).
9. Reproduce: select rules by `audit.rulesVersion`. Unknown version: Axis C `not_reproducible` with reason `unknown_rules_version`. Known: parse `audit/input.json`, check its hash, run the engine, canonicalize, compare to `audit/result.json` bytes. Also recompute totals arithmetic independently of the engine's own totals (reconciliation).
10. Assemble the result.

### 5.2 Token verification profile

1. `TimeStampResp.status` is 0 or 1. Content type is CMS SignedData; `eContentType` is id-ct-TSTInfo.
2. TSTInfo: version 1; imprint algorithm SHA-256; imprint length 32; `genTime` parsed as UTC; policy OID present.
3. Exactly one SignerInfo. `signedAttrs` present with content-type = id-ct-TSTInfo and `messageDigest` equal to digest(eContent) using the signer's digest algorithm (SHA-256 or SHA-384). Signature is computed over the DER of `signedAttrs` re-tagged as SET OF.
4. Signer certificate: found among embedded certificates by issuer and serial (or SKI). It must match `signingCertificateV2` (or v1 with SHA-1 only as a match aid, never as a trust anchor). Key usage allows digital signature or non-repudiation; extended key usage contains id-kp-timeStamping and is critical; basic constraints not CA.
5. Signature algorithm in {RSASSA-PKCS1-v1_5, RSASSA-PSS, ECDSA} with SHA-256 or SHA-384; RSA modulus at least 2048 bits; ECDSA P-256 or P-384. Anything else: `indeterminate` with reason `unsupported_algorithm`, never `pass`. Signature is checked with Web Crypto (`crypto.subtle.verify`, with DER to raw conversion for ECDSA).
6. Chain: build from the signer certificate through embedded intermediates to a pinned root. Maximum depth 5. At each link verify the certificate signature with the parent's key, name chaining by DER-equal subject and issuer, CA basic constraint and key-cert-sign where present, path length, validity.
7. Time: every certificate in the path must satisfy `notBefore <= genTime <= notAfter`. Not checked against the present date.
8. Revocation: not checked. Always listed as a limitation.
9. Result per token: `pass` (all above), `fail` (a check failed: bad signature, wrong imprint, EKU missing, expired at genTime), or `indeterminate` (valid structure but unsupported algorithm, no path to a pinned root, no embedded certificate, unreadable). Unknown root gives `rfc3161_unverifiable`, which is reported distinctly from `fail`.

Fail closed: any parser exception inside token verification becomes `indeterminate` with reason `unparseable_token`, unless it occurs on the anchor, where Axis A cannot be better than `intact_unanchored`.

### 5.3 Result model

```ts
type CheckStatus = 'pass' | 'fail' | 'indeterminate' | 'not_applicable'
interface Check { id: string; status: CheckStatus; code: string; message: string; path?: string }
interface VerificationResult {
  schema: 'cleardeposit.verification/1'
  referenceTimeUtc: string                 // injected, not read from a clock inside the library
  trust: { listVersion: string; roots: { name: string; spkiSha256: string }[] }
  integrity: 'intact_anchored' | 'intact_unanchored' | 'tampered' | 'indeterminate'
  anchor?: { status: CheckStatus; genTimeUtc?: string; authority?: string }
  items: { id: string; fileCheck: CheckStatus;
           timeEvidence: 'rfc3161_verified' | 'rfc3161_unverifiable' | 'hash_chain_only' | 'self_reported' | 'none';
           tier: 1 | 2 | null; tierLabel: string; boundedByAnchor: boolean; flags: string[] }[]
  reproducibility: 'reproduced' | 'mismatch' | 'not_reproducible'
  checks: Check[]
  limitations: string[]                    // always non-empty
}
```

Integrity rules: any `fail` among archive, manifest, file-hash or anchor-signature checks gives `tampered`; unreadable or unsupported gives `indeterminate`; consistent but no verified anchor gives `intact_unanchored`; otherwise `intact_anchored`.

## 6. Trust model

### 6.1 What is trusted

(1) the verifier code (the user can build it from source and diff it); (2) the pinned root list; (3) `crypto.subtle` of the host. Not trusted: the bundle's own certificates beyond chain building, the server, the manifest's claims.

### 6.2 Trust list

`src/lib/verify/trust/roots.ts` is generated by `scripts/gen-trust-roots.mjs` from PEM files in `trust/pem/`, each recorded with subject, SPKI SHA-256, notBefore, notAfter, source URL, date added and who approved it. Initial members are the roots found in real DigiCert and Sectigo tokens captured in spike V1.1, and nothing else. Mozilla's general root store is not used: its trust bits are for web and email, not time stamping.

Procedure to add a root: place PEM and metadata in `trust/pem/`, run the generator, review the diff, add a test with a real token, update `docs/trust-list.md`. The CLI `--trust-root` appends roots for a reviewer's own checks and prints them in the result.

### 6.3 Residual risks stated in every result

- Revocation not checked.
- Trust list may not include a TSA the sender used (shown as `rfc3161_unverifiable`).
- A timestamp proves existence by a time. It does not show who made the file, when a photo was taken, or where.
- Acknowledgement and sharing events come from the ClearDeposit service and are not independently verifiable.

## 7. UI

Export step (on `/property/:id/report`):

1. "Evidence in this packet" table: every file, kind, tier label, timestamp text, include toggle (documents default off).
2. Coverage checklist panel.
3. Assumptions panel: rules version, threshold, depreciation switch, useful-life table.
4. Sharing panel (moved from Baseline): create link, "Log that I shared this link", copy link, revoke.
5. Export bundle button, progress, anchor result, file name, and the metadata warning.

Verify page: drop zone, "Verify sample (valid)", "Verify sample (tampered)", three result sections matching the three axes, an items table, a limitations list, CLI and `openssl` instructions. All status text is words. Colour is secondary.

Report: the print view gains a calculation appendix (steps per claim), assumptions list, evidence-strength column and the anchor line. Replaces "verdict" language.

Landing: three cards and the demo button. The reconciliation preview card stays but its caption changes from "disputed deductions caught" to "deductions not yet supported by documents".

## 8. Test strategy

| Layer | Tests |
|---|---|
| canonical | Key order, unicode, integer limits, rejection cases, round-trip property test |
| zip | Writer then reader round trip; each malformed fixture from plan section 9; limits; fixed-timestamp determinism (same input gives same bytes) |
| tsr | Positive: real DigiCert and Sectigo tokens captured in V1.1. Positive and negative: OpenSSL-generated test PKI (bad signature, wrong imprint, no EKU, expired at genTime, SHA-1, unknown root, missing certs, truncated, indefinite length, deep nesting). Differential: the same corpus through `openssl ts -verify` in a local-only script (not in CI-less default `npm test`; recorded outputs committed) |
| verifyBundle | Valid bundle; each tamper (file, manifest, both, token swap, missing, extra, reorder, chain break); unanchored; unknown rules version; reproduction mismatch |
| engine v2 | Port every v1 test to the new vocabulary; add pending range, tenancy unknown, steps correctness, golden hashes per frozen rules version; property test `refundIfOnlyDocumented >= refundIfPendingAllowed` and reconciliation |
| attributes, coverage | Table tests; snapshot of wording |
| UI | Verify page states; export screen inclusions; no-network assertion during verification (Playwright, request listener) |
| server | `/api/timestamp` auth and limits; MIME allow-list; quota; integrity route |
| RLS | `check-rls.mjs` extended: user B cannot set `invoice_item_id` to user A's item; `in_packet` and `kind` immutability per grant |
| wording | Snapshot test over every user-facing string listing forbidden terms: "Verified" (unless validated), "delivered", "received by", "verdict", "approved", "denied" |
| Production | Smoke list in `docs/ops/prod-smoke.md` |

## 9. Rollout and compatibility

1. Migrations apply first and are additive, so the previous build keeps working during the swap.
2. V1.x ships with no schema or UI change and can land first.
3. Engine v2 ships beside v1. The UI switches in V2.6; v1 remains exported and tested.
4. Share snapshot adds fields and keeps old ones.
5. Demo seed gains documents and a `kind` field; the in-memory repository mirrors the backend repository, so the demo path is exercised by the same UI tests.
