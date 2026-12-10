# Deployment

landlord.exe is deployed with AWS Amplify Gen 3 (`amplify.jsonc`, app `handoverproof`).
- Build: `npm ci` then `node scripts/build-adapter.mjs`. This builds the SPA and the Node API and packages them with the Amplify Node.js adapter. `/api/*` goes to the server; everything else is static.
- Backend: Amplify Gen 3 Postgres and email/password auth. Migrations are in `migrations/`.
- Storage: one S3 bucket connected with the Amplify `s3` integration. Its settings are described in `docs/ops/s3-retention.md`.

There is **no automatic deployment from GitHub**. Deployments are run by the maintainer.

## Rules

Follow [AGENTS.md](AGENTS.md):
- Never use root credentials. Use the scoped IAM Identity Center profile, with short-lived credentials limited to deploying and reading this app.
- Before deploying, confirm:
  - the caller identity (`aws sts get-caller-identity`);
  - the target app and environment;
  - migration status (`aws amplifygen3 migration list --env production`);
  - the bucket settings (`node scripts/check-bucket-posture.mjs <bucket> <region>`);
  - that a previous deployment is available for rollback (`aws amplifygen3 deployment list -e production`).
- Production deploys and rollbacks need the maintainer's explicit approval.

## Steps

```bash
npm run build:adapter && node scripts/check-built-spa.mjs   # locally, with the target's backend URL and key
aws amplifygen3 deploy --env production                     # the build service runs deploy.install and deploy.build
aws amplifygen3 deployment list -e production                # confirm the new deployment is ACTIVE
node scripts/prod-smoke.mjs https://handoverproof.amplify.app
```

The build needs `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY`, `BUCKET_NAME` and `BUCKET_REGION`. Amplify provides them on its build service. A build without a bucket fails on purpose, because the Content Security Policy needs the bucket's origin.

After deploying, run the read-only checks in `docs/ops/prod-smoke.md`. Signed-in production checks use throwaway accounts and remove everything they create (`docs/ops/account-deletion.md`).

## Rollback

Roll back by routing production to the previous deployment (in the Amplify console, or with the `aws amplifygen3` rollback command for your CLI version: see `aws amplifygen3 help`), with the maintainer's approval. A web rollback does not roll back the database. Migrations are written to be additive, and recovery is described in `docs/ops/db-backup-and-rollback.md`.
