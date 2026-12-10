---
inclusion: always
---

# Security rules for every session (permanent)

These rules are mandatory and override convenience. The full list, with explanations, is in `AGENTS.md`.

- **No root, ever.** Use the scoped SSO profile `landlordexe-deployer` for AWS. If only root credentials are available, stop and report.
- **Check before acting.** Run `aws sts get-caller-identity` and confirm the app, environment and region before any cloud command. If anything is wrong, stop. Never fall back to other credentials or escalate privileges.
- **Never expose secrets.** Do not print or store credentials, session tokens, `Authorization` headers, signing keys, signatures, presigned URLs, keys, cookies or JWTs, including in chat. No unfiltered `--debug`, no `export-credentials`, no dumps of `~/.aws` or the environment.
- **Never send secrets or raw auth logs to AI services.**
- **Ask first** before destructive actions, IAM, identity, infrastructure or hosting changes, production deploys or rollbacks, and anything that may cost money.
- **Synthetic data only** in tests. Production test accounts are throwaway, and everything they create is purged.
- **Protect production:** data, row level security, tenant isolation, storage controls and rollback.
- **Scan before publishing:** working tree, full git history, tags and binaries (Gitleaks plus manual review). History rewrites need approval.
