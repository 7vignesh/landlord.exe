# landlord.exe

**Let's debug your deposit.** Evidence over excuses.

landlord.exe helps tenants keep a verifiable record of a rental's condition, check a landlord's deposit deductions against that record with fixed published rules, and hand the landlord (or a mediator) a report and an evidence bundle that anyone can check without trusting this app.

- **Live app:** https://handoverproof.amplify.app
- **Zero-login demo:** https://handoverproof.amplify.app/property/demo-unit-4b/baseline (sample data, runs entirely in your browser, nothing is sent to a server)
- **Verify a bundle:** https://handoverproof.amplify.app/verify

Built for the AWS Amplify *Your Ideas* hackathon (`#daily-life-enhancement`). The repository and the Amplify app keep the working name `handoverproof`; some file names and data formats keep the earlier name `cleardeposit` for compatibility (see [Preserved identifiers](#preserved-identifiers)).

> landlord.exe does arithmetic over evidence. It is **not legal advice**, does not predict outcomes, and deposit rules vary by jurisdiction. Refund figures are estimates, not entitlements.

![landlord.exe landing page](docs/screenshots/landing-desktop-light.png)

## The problem

When a tenancy ends, deductions are often made for damage that was already there, for items that had reached the end of their useful life, or for work with no invoice. Tenants rarely have a dated, trustworthy record, so the dispute turns into one person's word against another's, and many tenants give up money they could have recovered.

## What is different

- **Fingerprints, not screenshots.** Every photo and document is hashed (SHA-256) on the tenant's device before upload, and the server checks the stored file against that hash.
- **Honest about time.** A live capture is linked into the rental's tamper-evident hash chain. An RFC 3161 timestamp from an independent authority is used only when one is configured (production currently has none; see [Limitations](#known-limitations)). Imported older photos are always labelled `Retroactive / Self-Reported EXIF`. Demonstration timestamps are always called simulated.
- **Deductions checked by fixed rules.** Each charge is assessed deterministically: contradicted by the move-in record, past its assumed useful life, waiting for an itemized invoice (kept *pending*, never silently zeroed), or supported, possibly after an age adjustment. The refund is a range, and every step is shown.
- **Checkable without us.** The export is a ZIP bundle with the original files, a canonical manifest, the calculation input and result, a plain-text report and OpenSSL instructions. The Verify page checks a bundle locally in the browser and answers three separate questions: do the files match their fingerprints, is there independently validated timestamp evidence, and can the calculation be reproduced.

## Screenshots

All screenshots use the synthetic "Unit 4B" demonstration data.

| Deductions as a receipt | Move-out ghost overlay |
|---|---|
| ![Deductions screen](docs/screenshots/deductions-receipt.png) | ![Ghost overlay comparison](docs/screenshots/move-out-ghost-overlay.png) |
| **Verify: three separate answers** | **Settlement report** |
| ![Verify page with the demonstration bundle](docs/screenshots/verify-demonstration-bundle.png) | ![Printable settlement report](docs/screenshots/settlement-report.png) |

| Mobile, dark theme | |
|---|---|
| ![Landing on a phone, dark theme](docs/screenshots/landing-mobile-dark.png) | ![Move-in photos on a phone, dark theme](docs/screenshots/protect-mobile-dark.png) |

## Features

- **Protect (moving in):** room-by-room photos ("Take a new photo"), older photos with their own EXIF dates ("Import older photos"), and supporting documents (agreement, deposit receipt, inspection report, messages, invoices). Documents stay private unless the tenant includes them.
- **Move-out comparison:** before/after slider, side-by-side view and a ghost overlay with adjustable opacity for re-taking the same angle. Fully keyboard operable.
- **Dispute (moving out):** start from the landlord's charges, even with no move-in photos. Request itemized invoices with a generated, polite message.
- **Report and sharing:** a printable A4 settlement report, a read-only landlord link (no account needed) with an optional acknowledgement, and link revocation.
- **Evidence bundle and Verify:** a portable ZIP that anyone can check in the browser or with OpenSSL. Pre-existing bundles stay verifiable.
- **Privacy controls:** delete individual evidence, purge a property's evidence, and an operator procedure for account deletion.
- **Zero-login demo:** the Unit 4B scenario (deposit ₹1,20,000; claimed ₹55,650; estimated refund ₹94,950 to ₹1,08,450) runs entirely in the browser.
- Responsive from 320px, light and dark themes, WCAG 2.2 AA as the target. A one-off axe-core scan of the main screens and dialogs during the redesign found no violations; the script is `docs/design/landlord-exe-redesign/a11y.ts`. It is not part of CI.

## How a tenant uses it

```mermaid
flowchart LR
  A[Landing] -->|Try the live demo| D[Unit 4B demo<br/>in-browser only]
  A -->|I'm moving in| P[Protect: photos and documents]
  A -->|I'm moving out| X[Dispute: landlord's charges]
  P --> M[Move-out: same angles<br/>ghost overlay]
  M --> C[Deductions checked<br/>by fixed rules]
  X --> C
  C --> R[Report and share link]
  R --> B[Evidence bundle .zip]
  B --> V[Verify page or OpenSSL<br/>anyone, no account]
```

## Architecture

```mermaid
flowchart TB
  subgraph Browser
    SPA[React SPA<br/>SHA-256, EXIF, engine, verifier]
  end
  subgraph Amplify["AWS Amplify Gen 3 (app: handoverproof)"]
    CDN[Static hosting / CDN<br/>SPA, sample bundles, demo root cert]
    API[Node.js API /api/*<br/>Amplify Node adapter]
    BE[(Amplify backend<br/>Postgres + RLS, email sign-in)]
  end
  S3[(S3 evidence bucket<br/>SSE-S3, private)]
  TSA[[RFC 3161 authority<br/>optional, currently not configured]]

  SPA -- HTML, JS, CSS --> CDN
  SPA -- sign-in, rows under RLS --> BE
  SPA -- /api: upload reservations, finalize,<br/>download URLs, purge, share --> API
  API -- service identity --> BE
  API -- presigned PUT/GET, copy, delete --> S3
  SPA -- presigned PUT to tmp/, presigned GET --> S3
  API -. hash only .-> TSA
```

| Part | What it does | Where |
|---|---|---|
| Amplify Gen 3 hosting | Serves the SPA and public files (sample bundles, demonstration root certificate); routes `/api/*` to the Node server | `amplify.jsonc`, `scripts/build-adapter.mjs` |
| Amplify Gen 3 backend | Postgres with row level security on every table, and email/password sign-in. The SPA queries its own rows as the signed-in user | `migrations/*.sql` |
| Node API | Upload reservations, server-side promotion of staged uploads after hash and size checks, presigned download URLs, evidence deletion, workspace purge, share links and acknowledgements, the timestamp relay | `server/` |
| S3 (Amplify integration) | Private evidence storage, SSE-S3. Browsers may only PUT to `tmp/` staging keys; the server promotes verified objects to permanent keys. A lifecycle rule expires only `tmp/` | `server/s3.ts`, `docs/ops/s3-retention.md` |

### Evidence flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant S as S3
  participant D as Postgres (RLS)
  B->>B: SHA-256 of the original bytes (never recompressed)
  B->>A: reserve upload (workspace, kind, size, sha256)
  A->>D: check ownership, record reservation
  A-->>B: presigned PUT to tmp/ (signed length and checksum)
  B->>S: PUT original file
  B->>A: finalize (provenance, dates, tags)
  A->>S: verify size and SHA-256, copy to permanent key, delete staging copy
  A->>D: evidence row (+ hash-chain row, or validated RFC 3161 token)
```

### Verification

The verifier (`src/lib/verify/`) runs entirely in the browser and makes no network requests. Trust comes only from pinned roots in `src/lib/trustAnchors.ts`:
- production roots: none yet;
- one demonstration root, whose private key is intentionally public. Tokens under it are always reported as demonstration evidence.

Bundles are strict ZIPs with a canonical JSON manifest (`cleardeposit.bundle/1`). The OpenSSL steps in each bundle's `verify.txt` are exercised by the test suite. Wording rules for results live in `src/lib/verify/present.ts`.

### Financial calculations

- The assessment engine (`src/lib/audit/v2/`) is pure TypeScript: no clock, randomness, network or I/O.
- All money is integer minor units (paise). Rounding happens at one documented step.
- The rules are versioned (`assessment-2.0.0`). An exported bundle carries the rules version, input and result, so the result can be recomputed and compared.
- The engine is covered by unit tests, including boundary cases.
- Useful-life and invoice-threshold presets are generic rules of thumb, not any jurisdiction's law, and the report says so.

## Privacy and security model

- Tenants' data is isolated by Postgres row level security on every table. Cross-account access is covered by automated tests.
- Evidence objects are private and reachable only through short-lived presigned URLs, issued to the owner or through a share link. The bucket blocks public access, uses SSE-S3 and expires only `tmp/` staging objects; `scripts/check-bucket-posture.mjs` checks this.
- Share links are read-only, revocable and expire after 30 days. Viewing and acknowledgement are logged without identifying the viewer.
- The demo never contacts the server.
- The app has a strict Content Security Policy (no `unsafe-inline` or `unsafe-eval`, no wildcard hosts), an anti-framing guard, and `no-store`, `nosniff` and `DENY` framing headers on API JSON responses.
- Operational security rules for contributors and coding agents are in [AGENTS.md](AGENTS.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Local development

Requirements: Node.js 22 (the version used in development), Docker Desktop (local backend and MinIO for evidence storage), and the AWS CLI v2 with Amplify Gen 3 support for the local backend.

```bash
npm ci
aws amplifygen3 local run        # starts the local backend, applies migrations, runs `npm run dev` (Vite + API)
# open the printed URL (default http://localhost:5173)
```

The zero-login demo works without Docker or a backend. More detail in [docs/development.md](docs/development.md).

## Testing

```bash
npx tsc --noEmit -p tsconfig.app.json && npx tsc --noEmit -p tsconfig.server.json
npm run lint
npx vitest run                    # unit, UI (jsdom), engine, verifier; OpenSSL interop tests run only if OpenSSL is at C:/msys64/ucrt64/bin/openssl.exe, otherwise they are skipped
npm run test:e2e                  # Playwright against the local stack, desktop 1280x800 and phone 390x844
node scripts/smoke.mjs http://localhost:5173
```

End-to-end tests create throwaway local accounts and remove them afterwards. Tests use synthetic data only.

## Deployment

See [docs/deployment.md](docs/deployment.md). Production deployments use a scoped, short-lived IAM Identity Center role, never root credentials. There is no automatic deployment from GitHub.

## Known limitations

- **No independent timestamps in production yet.** No RFC 3161 authority with suitable terms and a working service has been configured (`docs/ops/tsa-terms.md`). Live captures are hash-chained (order only, no outside time) and exported bundles verify as "Intact, but not anchored".
- **Certificate revocation is not checked** by the offline verifier. Every result says so.
- **Rate limiting is per server process.**
- **The CSP is a `<meta>` tag**, because the hosting manifest cannot set static response headers. So there is no `frame-ancestors` (an anti-frame script is used instead) and no violation reporting.
- **Unknown URLs** may show the CDN's plain 404 page instead of the app's own.
- Physical camera testing on Android and iPhone, and validation with real renters, are still to be done.

## Preserved identifiers

Renamed from ClearDeposit to landlord.exe. These keep the old name so existing data, links and bundles keep working:
- the `cleardeposit-theme` storage key;
- the bundle schemas `cleardeposit.bundle/1`, `cleardeposit.audit-input/2` and `cleardeposit.verification/1`, and the `cleardeposit-bundle-*.zip` file names;
- `/trust/cleardeposit-demonstration-root.pem` and its certificate subject;
- the `HP-` proof-ID prefix;
- the npm package name;
- database, API and AWS resource names.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE). Bundled fonts (Plus Jakarta Sans, JetBrains Mono, via Fontsource) are licensed under the SIL Open Font License 1.1.
