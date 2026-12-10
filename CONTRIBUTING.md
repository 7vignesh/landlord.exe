# Contributing to landlord.exe

Thanks for your interest. This started as a hackathon project. Small, focused contributions are the most useful.

## Before you start

- Read [AGENTS.md](AGENTS.md). Its security and data rules apply to people and coding agents alike:
  - never commit secrets or real tenant data;
  - no AWS root credentials;
  - ask before anything destructive.
- For anything larger than a fix, open an issue first to agree on the approach.

## Setup

See [docs/development.md](docs/development.md). Short version: `npm ci`, then `aws amplifygen3 local run` (needs Docker). The zero-login demo works without either.

## Rules that keep the product honest

- **Money:** the engine in `src/lib/audit/v2/` stays pure. That means no clock, randomness or I/O, and integer minor units only. A rule change needs a test change in the same commit, and a new rules version if results change.
- **Evidence labels:** use the constants in `src/lib/provenance.ts`. Live captures and retroactive imports must never look the same, and simulated timestamps must never look trusted.
- **Compatibility:** do not change bundle schemas, trust anchors, storage keys or the identifiers listed under *Preserved identifiers* in the README without a migration plan.
- **Not legal advice:** keep estimates distinct from entitlements, and keep the disclaimers.

## Checks before a pull request

```bash
npx tsc --noEmit -p tsconfig.app.json && npx tsc --noEmit -p tsconfig.server.json
npm run lint
npx vitest run
npm run test:e2e            # for UI or flow changes (needs the local stack)
```

Add or update tests for what you change. Use synthetic fixtures (`tests/fixtures/`) and `@example.com` addresses.

## Commits and pull requests

- Use focused commits with messages that describe the actual change, for example `fix: ...`, `docs: ...` or `security: ...`.
- Describe what you changed, how you tested it, and any screenshots, using demo data only.
- By contributing, you agree your contribution is licensed under the [MIT License](LICENSE).
