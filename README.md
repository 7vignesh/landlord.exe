# ClearDeposit

Document your rental. Challenge unsupported deductions. Settle with evidence anyone can check.

Built for the AWS Amplify Your Ideas Hackathon (#daily-life-enhancement). Live: https://handoverproof.amplify.app (the repository and Amplify app keep the working name `handoverproof`).

## The problem

When a tenancy ends, landlords often deduct from the deposit for damage that was already there, for an item that had reached the end of its life, or for work with no invoice. Tenants rarely have a dated record, so the dispute becomes one person's word against another's, and the tenant usually gives up.

## What ClearDeposit does

Three entry points, no sign-up needed to try the demo:

- **Protect (moving in).** Photograph each room. Every file is fingerprinted (SHA-256) on the device. When a time authority is configured, it is also RFC 3161 timestamped; otherwise it joins a labelled hash chain. At move-out, a ghost overlay lines up the same angles.
- **Dispute (deductions already made).** Start from the landlord's charges, with or without move-in photos. Add the deduction statement, the agreement, receipts and invoices; documents stay private until you include them. Each charge is assessed by fixed, published rules:
  - contradicted by the move-in record
  - past its assumed useful life
  - waiting for an itemized invoice (kept as *pending*, never zeroed)
  - supported, possibly after an age adjustment
  The refund is shown as a range with every assumption and calculation step.
- **Verify (someone sent you a bundle).** A portable ZIP bundle holds the original files, a canonical manifest anchored by an RFC 3161 token, per-file tokens, the calculation input and result, a plain-text report and OpenSSL instructions. The `/verify` page checks it entirely in the browser, with nothing uploaded, on three separate axes:
  - **Bundle integrity:** verified and anchored, verified but unanchored, failed, or indeterminate.
  - **Timestamp evidence per item:** independently verified, demonstration, unverifiable, invalid, hash chain only, or self-reported.
  - **Calculation reproducibility:** the stored figures are recomputed from the stored input under the named rules version.

The **zero-login demo** ("Launch Live Move-Out Demo (Unit 4B)") runs on static in-browser data and writes nothing to the server.

### What the evidence does not prove

- A timestamp shows that an exact file existed by a time. It does not show when or where a photo was taken, who took it, or that it is unedited.
- Imported photos and documents are always labelled *Retroactive / Self-Reported*: their dates come from file metadata or from the tenant.
- Revocation is not checked: the verifier works offline.
- Sharing records say what happened to a link ("opened, visitor not identified"; "acknowledged through the link, identity not verified"). They never claim delivery or identify a person. An acknowledgement is bound to the SHA-256 of the packet that was on screen.
- The figures are arithmetic over the supplied evidence and stated assumptions. They are not legal advice and do not predict an outcome.

## Check a bundle without ClearDeposit

```
openssl ts -verify -data manifest.json -in manifest.tsr -CAfile root.pem   # root.pem from the time authority itself
openssl ts -reply -in manifest.tsr -text                                    # the time
sha256sum evidence/* timestamps/* audit/*                                   # compare with manifest.json
```

Each bundle's `verify.txt` lists the exact commands, including one per timestamped file. The test suite extracts an exported bundle and runs those commands with OpenSSL.

## Architecture

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Backend | AWS Amplify Gen 3: PostgreSQL with row level security, email and password auth |
| API | One Node server (`server/`) through the Amplify Node.js adapter: presigned S3 URLs, timestamp relay, share links, purge |
| Storage | Private S3 bucket, SSE-S3, TLS-only, block public access, 5-minute signed URLs; uploads must match the sealed SHA-256 |
| Assessment | Pure TypeScript, integer cents, versioned rules (`assessment-2.0.0`, pinned by golden hashes); v1 kept frozen |
| Verification | `src/lib/verify/`: strict STORE-only ZIP reader, canonical JSON, PKI.js for CMS and X.509 with explicit RFC 3161 checks, configured trust anchors only. No DOM, Node, network or clock (a test pins its import graph) |

No AWS service beyond Amplify hosting, its database and auth, and one S3 bucket is used.

## Time-stamping authorities

The relay has no built-in authority. It uses the one the operator sets in `TSA_UPSTREAMS` (`[{ "name", "url", "minIntervalMs"? }]`). Public DigiCert and Sectigo endpoints are documented for code signing. Permission for evidence timestamping has not been established (`docs/ops/tsa-terms.md`). Until a provider is configured, captures use the labelled hash chain and bundles are marked unanchored. The sample bundles are signed by a throwaway **demonstration authority** whose key is public. The verifier reports its tokens as demonstration evidence, never as independent evidence.

## Local setup

Prerequisites: Node.js 22.12+, Docker, AWS CLI v2 with `amplifygen3`, OpenSSL (for the reference tests). No AWS credentials are needed locally.

```bash
npm install
aws amplifygen3 local run          # Postgres, auth and MinIO in Docker; applies migrations; starts Vite and the API
npm test                           # unit, integration and UI tests (Vitest)
npm run test:e2e                   # full-stack Playwright on desktop and phone (needs the local stack)
npm run typecheck && npx tsc --noEmit -p tsconfig.server.json && npm run lint
npm run build:adapter && node scripts/verify-adapter-boot.mjs
```

Fixtures and samples are generated, deterministic, and committed:

```bash
node scripts/gen-tsa-fixtures.mjs      # OpenSSL test PKI and adversarial tokens
node scripts/openssl-reference.mjs     # records `openssl ts -verify` results the tests compare against
npx tsx scripts/gen-sample-bundles.ts  # Unit 4B sample bundles (genuine and tampered)
```

Operations: `docs/ops/s3-retention.md` (bucket inspection and the pending lifecycle and CORS fix), `docs/ops/prod-smoke.md` (production checks), `scripts/check-bucket-posture.mjs` and `scripts/prod-smoke.mjs` (read-only).

Specifications: `.kiro/specs/v2/` (current), `.kiro/specs/mvp/` (original).

## License

MIT. See `LICENSE`.
