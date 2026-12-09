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
| A5 | API headers | `cache-control: no-store`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, CSP `frame-ancestors 'none'` |
| A5b | App (CDN) headers on `/` and `/share/x` | Record what the CDN sends. Today the platform serves `dist` itself; `x-frame-options`/CSP are set by `server/http.ts` only in local static mode. If the CDN sends none, framing protection for the share page is **missing in production** (see Remaining limitations) |
| A9 | Built artifact | `node scripts/check-built-spa.mjs https://<backend-url>` on the build that is deployed: backend URL and key are in the SPA bundle; SPA rewrites present |
| A6 | `/samples/*.zip`, `/trust/*.pem` | served |
| A7 | Bucket posture | no lifecycle rule outside `tmp/`; public access blocked; SSE; TLS-only; CORS allows the production origin |
| A8 | Demo in a browser | loads without sign-in; no `/api` calls; Verify page shows "Demonstration only — not independently timestamped" for the genuine sample and "Changed or damaged" for the tampered one; no console errors; no horizontal overflow at 390x844 |

## B. One throwaway account on production (needs approval)

| # | Check |
|---|---|
| B1 | Sign up, receive the verification email, sign in, reload keeps the session |
| B2 | Start a dispute (deposit and move-out date only) and a protect workspace |
| B3 | Live capture of a small image: hash-chain fallback while no authority is configured; RFC 3161 token once one is |
| B4 | Upload round trip from the production origin: reserve, presigned PUT (SSE, checksum, signed length), finalize. CORS was fixed 2026-12-10 |
| B4b | Oversize and false-size uploads against real S3: PUT a body longer than the reserved size to the presigned URL -> 403 from S3 (signature covers `content-length`); finalize after a wrong-type upload -> 422 and the object is gone |
| B4d | **N1 replay check (real S3)**: the presigned URL's path starts with `/tmp/`; after finalize the evidence row's `storage_key` is outside `tmp/`. Delete the item, then replay the same PUT within 5 minutes: the permanent key stays absent (HeadObject 404), the replayed `tmp/` object is gone after the next sweep (at most a few minutes while the app is running). Repeat after a purge |
| B4e | `CopySourceIfMatch` on real S3: finalize succeeds (copy accepted with the validated ETag); the permanent object has SSE-S3 and a SHA-256 checksum equal to the item's hash (`head-object --checksum-mode ENABLED`) |
| B4f | A token-bearing capture is stored with `validation = server_validated` only once a production root is configured; until then it is `live_chain` |
| B4c | Concurrent reservations on one workspace stop at 100 items / 240 MB |
| B5 | Upload a PDF document; a renamed non-PDF is refused; the 101st file is refused |
| B6 | Add charges, see the range, open the report |
| B7 | Share link: open in a private window, acknowledge (digest stored), revoke (link returns 404) |
| B8 | Export the bundle and check it on `/verify` |
| B9 | Purge: zero evidence, chain, claim, audit-run, link and reservation rows and zero objects for that workspace; the property record stays |
| B9b | Delete one photo from a three-photo chain, export, verify: chain intact, one entry noted as deleted |
| B10 | Delete the throwaway account |

## C. Local only (destructive, multi-user, or needs service-role access)

- `npm run test:e2e`: 11 flows on desktop (1280x800) and phone (390x844), Microsoft Edge: demo, auth, protect start, live capture with SSE and checksum, retroactive import, ghost overlay, deductions with ranges, landlord link with acknowledgement digest and revocation, cross-account RLS, purge, dispute start with a private document, export and local verification.
- `scripts/check-rls.mjs` (two throwaway users).
- `npx vitest run server/evidence.integration.test.ts`: storage abuse (false size, MIME spoofing, concurrent quota, abandoned uploads), forged provenance and tokens, grants, chain deletion (first, middle, last, repeated), purge and delete fault injection, share-link expiry bound, concurrent acknowledgements. Needs the local stack and MinIO; MinIO results do not prove AWS behaviour (B4b covers that).
- `npx tsx scripts/verify-adapter-boot.mjs`-style boot check of the built artifact: `node scripts/verify-adapter-boot.mjs`.

## D. Periodic

- Weekly and after any infrastructure change: `check-bucket-posture.mjs`.
- Monthly: HEAD the oldest evidence object.

## Production run 2026-12-09 (deployment vhs6ofsw3v, commit 61c44c6)

Observed on production, not locally:

- A (read-only): `prod-smoke.mjs` 16/17. FAIL: `/trust/cleardeposit-demonstration-root.pem` is 404 (excluded from the upload by the `*.pem` ignore rule; fixed in e916120, **not yet deployed**). Browser `smoke.mjs`: phone, desktop, dark, theme toggle OK; public-routes FAIL: an unknown path (`/nope`) gets the CDN's plain 404 instead of the app's not-found page (cosmetic; no SPA fallback for unlisted paths).
- B and B4: `npx tsx scripts/prod-e2e.ts` 71/71 PASS on the second run (the first run's 6 failures were missing waits in the script, fixed). Covers sign-up/sign-in/sign-out, session reload, route guard, deep link, real-browser capture and document upload from the production origin, S3 CORS preflight, staging-only URLs, ETag-conditioned promotion with exact length, SSE-S3 and SHA-256 on the permanent object, signed length longer and shorter refused by real S3, MIME spoofing, server-side EXIF, fabricated token, Data API bypass, cross-account isolation, 105 concurrent reservations (100 granted), replay after delete and after purge (permanent key stays absent; staging removed by the sweep), share snapshot binding, concurrent acknowledgements, 31-day bound, link expiry, revoke-all, dispute calculation and range, export UNANCHORED, Verify "Intact, but not anchored", figures reproduced, tampered export detected, the browser verifier sends nothing, the zero-login demo and both demo samples.
- B4f: NOT APPLICABLE (timestamping disabled).
- Cleanup: purge-first procedure for all 6 test identities (waited out one replay window), then identity deletion. Afterwards production held 0 users, 0 rows in every evidence table, 0 objects in the bucket.
