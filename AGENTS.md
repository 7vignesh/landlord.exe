# Instructions for coding agents

These rules apply to every automated coding agent and AI-assisted session working in this repository, in addition to
`.kiro/steering/*.md`. They are permanent. If a task conflicts with them, stop and ask the maintainer.

## Project in one paragraph

landlord.exe ("Let's debug your deposit.") is a React + TypeScript single-page app with a small Node API, hosted on AWS
Amplify Gen 3 with an Amplify Gen 3 backend (Postgres with row level security, email/password sign-in) and one S3 bucket
for evidence. The repository and Amplify app keep the working name `handoverproof`. See `README.md` and `docs/architecture.md`.

## Security rules (mandatory)

### AWS access
1. **Never use AWS root credentials** for development, testing or deployment. If the only credentials available are root, stop and report it.
2. Use the scoped IAM Identity Center profile `landlordexe-deployer` (short-lived, 1-hour sessions). Never create IAM users, access keys or long-lived credentials.
3. Before any cloud command, verify the identity and the target:
   - `aws sts get-caller-identity` must show `assumed-role/AWSReservedSSO_LandlordExeDeployer_*`;
   - the target must be the intended app (`handoverproof`), environment (`production` or `preview`) and region (`us-east-1`).
4. If the identity, environment or permissions are wrong, **stop**. Never fall back to root, another profile or environment-variable credentials, and never widen permissions yourself. IAM changes are proposed to the maintainer, who applies them.
5. Get explicit approval before:
   - destructive operations (deleting data, users, environments, deployments, storage objects);
   - IAM or identity changes and infrastructure or hosting-configuration changes;
   - production deployments and rollbacks;
   - enabling services that can cost money.

### Secrets and logs
6. **Never print, log, commit or paste** credentials, session tokens, `Authorization` headers, signing keys, SigV4 signatures, presigned URLs, publishable or service keys, cookies or JWTs. This covers terminal output, test output, documentation, screenshots, issue text and chat.
7. Do not run AWS CLI commands with an unfiltered `--debug`. Send debug output through a redaction filter that removes the items in rule 6 before anything is displayed or stored. Never print `aws configure export-credentials`, files under `~/.aws/`, or environment dumps.
8. Do not send credentials, raw authentication logs, `.env`/`.secrets/` contents or production database output to AI services, including the assistant you are running in.
9. Local secrets live only in git-ignored locations (`.secrets/`, `.env*`, `amplify.local.json`). Never move them into tracked files. `.env.example` holds placeholders only.

### Data
10. **Never use real tenant data** for automated testing. Use synthetic files (`tests/fixtures/`), `@example.com` addresses and the in-browser Unit 4B demo.
11. Production test runs use dedicated throwaway accounts and remove everything they create:
    - purge each workspace through the app (`POST /api/workspaces/:id/purge` with `deleteProperty`);
    - wait out the 5-minute upload-URL replay window and confirm no objects remain;
    - only then have the maintainer delete the throwaway sign-in identities (`docs/ops/account-deletion.md`).

    Do not read, change or delete anyone else's data.
12. Preserve production data, row level security, tenant isolation, the evidence storage controls (staging keys, SSE, lifecycle limited to `tmp/`) and rollback capability. Never weaken a control to make a test pass.
13. Never commit or publish private evidence, database backups, deployment logs or operational secrets.

### Publication
14. Before anything is made public (pushing to a public remote, publishing a release, sharing an archive), scan the working tree, **all reachable git history**, tags and binary assets for secrets and private information. Use a secret scanner such as Gitleaks plus a manual review. Deleting a file in a new commit does not remove it from history: history rewrites need the maintainer's approval.

## Product rules (from `.kiro/steering/hackathon-rules.md`)
- Money logic is pure TypeScript using integer minor units (paise), with no clock, randomness or I/O, and is covered by tests. Changing a rule needs a test change in the same commit.
- Live captures (Tier 1) and retroactive imports (Tier 2, `Retroactive / Self-Reported EXIF`) stay distinct. Use the labels in `src/lib/provenance.ts`.
- Demonstration and simulated timestamps are never presented as independent, trusted timestamps.
- Reports are arithmetic over evidence, not legal advice, and say so.
- The zero-login Unit 4B demo stays reachable from the landing page and runs entirely in the browser.

## Working practices
- Run `npx tsc --noEmit -p tsconfig.app.json`, `npx tsc --noEmit -p tsconfig.server.json`, `npm run lint` and `npx vitest run` before committing; run Playwright (`npm run test:e2e`) for UI or flow changes.
- Keep commits focused, with messages that describe the actual change. Never rewrite published history or backdate commits.
