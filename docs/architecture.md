# Architecture

The README has the overview and diagrams. This page maps them to the code.

## Code map

| Path | Contents |
|---|---|
| `src/pages/`, `src/components/` | React screens: landing, Protect (baseline), Evidence, Move-out, Deductions (audit), Report, Share, Verify, sign-in, properties |
| `src/lib/audit/v2/` | The assessment engine: pure, integer minor units, versioned rules (`rules.ts`), plain-language descriptions (`describe.ts`), settlement messages |
| `src/lib/capture.ts`, `src/lib/saveCapture.ts`, `src/lib/exif.ts`, `src/lib/hash.ts` | Fingerprinting, EXIF reading, the hash chain, saving live and retroactive evidence |
| `src/lib/provenance.ts` | The only place the evidence labels are defined (Tier 1 live captures, Tier 2 retroactive imports) |
| `src/lib/bundle/` | Building the evidence bundle: manifest, report text, `verify.txt` |
| `src/lib/verify/` | The offline verifier: strict ZIP reader, manifest validation, RFC 3161 / CMS checks with PKI.js, result wording (`present.ts`) |
| `src/lib/trustAnchors.ts` | Pinned trust roots: production (none yet) and the demonstration root |
| `src/lib/repo/` | The data layer: `backendRepo.ts` (Amplify backend and API) and `demoRepo.ts` (the in-browser Unit 4B demo) |
| `server/` | The Node API: `app.ts` (routes), `routes/evidence.ts`, `routes/share.ts`, `routes/timestamp.ts`, `s3.ts`, `accountPurge.ts` |
| `migrations/` | Postgres schema, grants and row level security policies |
| `scripts/` | Build adapter, CSP, sample bundle generation, smoke and posture checks |

## API routes (`server/app.ts`)

| Route | Purpose |
|---|---|
| `GET /api/health` | `{ ok, timestamping }` |
| `POST /api/evidence/upload-url` | reserve an upload: presigned PUT to a `tmp/` staging key with signed length and checksum |
| `POST /api/evidence/finalize` | verify the staged object (size, SHA-256), promote it, record evidence, chain or token |
| `POST /api/evidence/urls` | short-lived presigned GET URLs for the owner's evidence |
| `DELETE /api/evidence/:id` | delete one evidence item and its objects |
| `POST /api/workspaces/:id/purge` | purge a property's evidence, share links, claims and calculations (optionally the property) |
| `GET /api/share/:token`, `POST /api/share/:token/acknowledge` | read-only landlord view and acknowledgement |
| `POST /api/timestamp` | authenticated RFC 3161 relay (answers 503 while no authority is configured) |

All routes except health, share and acknowledge need a signed-in user's token. Ownership is checked against the database as that user, so row level security applies.

## Data (`migrations/`)

Tables:
- `workspaces`, `rooms`, `evidence_items`, `timestamp_tokens`, `hash_chain`, `claims`, `audit_runs`;
- `share_links`, `share_events`, `share_events_duplicate_acks`;
- `upload_reservations`, `pending_object_deletions`, `purge_receipts`.

Every table has row level security, so a user reaches only their own rows. Some writes are narrower still: for example, users may insert only certain `share_events` kinds. Writes that must stay consistent go through server functions called only by the API's service identity, for example finalizing evidence and purging.

## Trust boundaries

1. **The browser** is trusted for nothing the server can't check. The server re-checks size and SHA-256 before an upload becomes evidence, and validates any RFC 3161 token against pinned roots.
2. **The verifier** trusts only its pinned roots, and it reports demonstration and unverifiable tokens as such.
3. **Share links** expose a read-only snapshot. Opening and acknowledging are logged without identifying the viewer.
