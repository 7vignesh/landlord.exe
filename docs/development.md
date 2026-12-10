# Local development

## Requirements

- Node.js 22 (the version used in development) and npm.
- Docker Desktop, for the local Amplify backend (Postgres and auth) and MinIO (S3-compatible evidence storage).
- The AWS CLI v2 with the `amplifygen3` commands (`aws amplifygen3 local ...`). The local stack needs no AWS account access.
- Optional: OpenSSL at `C:/msys64/ucrt64/bin/openssl.exe`, the path the interoperability tests look for. Without it those tests are skipped.

## Run

```bash
npm ci
aws amplifygen3 local run
```

`local run` starts the local backend, applies `migrations/*.sql` and runs `npm run dev`. That command:
1. starts MinIO (`scripts/storage.mjs`, which writes credentials to the git-ignored `.secrets/minio.env`);
2. starts the API server (`server/index.ts`, port 8787);
3. starts Vite (port 5173), which proxies `/api` to the API server.

Open http://localhost:5173. If the dev port changes, the local backend trusts the new origin automatically. Set `PORT=5173` to keep the default.

Useful commands:

| Command | Purpose |
|---|---|
| `npm run dev:vite` | Vite only (the demo works; signed-in features need the API) |
| `npm run build` | type check, SPA build, server build |
| `npm run build:adapter` | the deployable artifact in `.amplify/` (needs `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`) |
| `node scripts/check-built-spa.mjs` | checks the built SPA: backend config, Content Security Policy, SPA rewrites |
| `node scripts/verify-adapter-boot.mjs` | boots the built server artifact locally |
| `npx tsx scripts/gen-sample-bundles.ts` | regenerates the public sample bundles (deterministic; the demonstration root is unchanged) |

Production builds add a Content Security Policy to `index.html` (`scripts/csp.ts`). The dev server does not, so that Vite's hot reload works. To test the policy locally, serve a production build with `npx vite preview`.

## Tests

```bash
npx tsc --noEmit -p tsconfig.app.json
npx tsc --noEmit -p tsconfig.server.json
npm run lint
npx vitest run
npm run test:e2e
node scripts/smoke.mjs http://localhost:5173
```

- `vitest` covers:
  - the engine, bundle, verifier, PKI profile and EXIF handling;
  - UI flows in jsdom against the in-browser demo;
  - server routes against the local stack.
- Playwright (`tests/e2e/`) runs against the local stack at 1280x800 and 390x844. It covers sign-up, uploads, the audit, sharing, cross-account isolation, purge, export and verification. It creates throwaway local accounts and deletes them, with their rows and stored objects, in global teardown.
- Data is synthetic only. Fixtures are in `tests/fixtures/`.
