# Production smoke and end-to-end test plan

Production gets read-only checks plus, with approval, one throwaway account that is deleted afterwards. Destructive and multi-user checks (purge, cross-account RLS, quota, migration upgrade) run on the local stack only: the `preview` environment has no backend branch (see `s3-retention.md`).

Nothing here runs against production without the user's approval of the target.

## A. Read-only, after every deployment

```
node scripts/prod-smoke.mjs https://handoverproof.amplify.app
node scripts/check-bucket-posture.mjs <bucket> us-east-1     # needs AWS credentials, Get* calls only
node scripts/smoke.mjs https://handoverproof.amplify.app     # browser: demo, Verify page, 390x844 overflow
```

| # | Check | Pass |
|---|---|---|
| A1 | Every SPA route (`/`, `/signin`, `/properties`, `/verify`, `/start/protect`, `/start/dispute`, `/property/...`, `/share/...`) | 200 with the app shell. A 404 means the route is missing from `amplify.jsonc` |
| A2 | `/api/health` | `{ ok: true, timestamping: <bool> }`; `timestamping` false until a permitted authority is configured |
| A3 | Unknown API route, tenant routes, timestamp relay without a session | 404, 401, 401 |
| A4 | Malformed share token | 404 JSON, no stack trace |
| A5 | API headers | `cache-control: no-store`, `x-content-type-options: nosniff` |
| A6 | `/samples/*.zip`, `/trust/*.pem` | served |
| A7 | Bucket posture | no lifecycle rule outside `tmp/`; public access blocked; SSE; TLS-only; CORS allows the production origin |
| A8 | Demo in a browser | loads without sign-in; no `/api` calls; Verify page shows "Intact and anchored" for the genuine sample and "Changed or damaged" for the tampered one; no console errors; no horizontal overflow at 390x844 |

## B. One throwaway account on production (needs approval)

| # | Check |
|---|---|
| B1 | Sign up, receive the verification email, sign in, reload keeps the session |
| B2 | Start a dispute (deposit and move-out date only) and a protect workspace |
| B3 | Live capture of a small image: hash-chain fallback while no authority is configured; RFC 3161 token once one is |
| B4 | Upload round trip: presigned PUT with SSE and checksum succeeds from the production origin (fails today: CORS, see `s3-retention.md`) |
| B5 | Upload a PDF document; a renamed non-PDF is refused; the 101st file is refused |
| B6 | Add charges, see the range, open the report |
| B7 | Share link: open in a private window, acknowledge (digest stored), revoke (link returns 404) |
| B8 | Export the bundle and check it on `/verify` |
| B9 | Purge: zero rows and zero objects for that workspace |
| B10 | Delete the throwaway account |

## C. Local only (destructive, multi-user, or needs service-role access)

- `npm run test:e2e`: 11 flows on desktop (1280x800) and phone (390x844), Microsoft Edge: demo, auth, protect start, live capture with SSE and checksum, retroactive import, ghost overlay, deductions with ranges, landlord link with acknowledgement digest and revocation, cross-account RLS, purge, dispute start with a private document, export and local verification.
- `scripts/check-rls.mjs` (two throwaway users).
- `npx tsx scripts/verify-adapter-boot.mjs`-style boot check of the built artifact: `node scripts/verify-adapter-boot.mjs`.

## D. Periodic

- Weekly and after any infrastructure change: `check-bucket-posture.mjs`.
- Monthly: HEAD the oldest evidence object.
