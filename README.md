# handoverproof

> Working name. Branding is not final.

Evidence-first protection for renters' security deposits. Built for the AWS Amplify Your Ideas Hackathon (#daily-life-enhancement).

## The problem

When a tenancy ends, landlords often deduct from the security deposit for "damage" that was already there at move-in, is normal wear and tear, or is claimed without an itemized invoice. Tenants usually have no dated, tamper-evident record of the unit's condition, so the dispute becomes one person's word against another's.

handoverproof gives tenants a defensible record and a calm, factual way to respond:

- Move-in baseline photos with cryptographic hashes and trusted timestamps.
- A "ghost overlay" so move-out photos match move-in angles one to one.
- A deterministic audit of each landlord deduction (no AI guesswork in the numbers).
- A polite, printable settlement packet.

## Architecture

| Layer | Choice |
|---|---|
| Frontend | Vite, React, TypeScript, Tailwind CSS |
| Backend | AWS Amplify Gen 3 (`aws amplifygen3`) |
| Database | PostgreSQL with row level security (Amplify local stack and cloud backend) |
| Auth | Amplify Gen 3 auth (email and password); no-login demo workspace |
| Evidence storage | S3, SSE-S3 encryption, short-lived signed URLs (see `.kiro/specs/mvp/design.md` for the local-development approach) |
| Trusted time | RFC 3161 timestamp tokens (`.tsr` metadata in PostgreSQL), hash-chain fallback |
| Audit engine | Pure TypeScript, tested with Vitest |

Details: `.kiro/specs/mvp/requirements.md`, `design.md`, `tasks.md`. Hackathon toolkit proof: `docs/toolkit-proof.md`.

## Local setup

Prerequisites: Node.js 22.12+, npm, Docker running, AWS CLI v2 with `amplifygen3`. The local stack needs no AWS credentials.

```bash
npm install
aws amplifygen3 local run     # starts Postgres + auth in Docker, applies migrations, starts Vite
```

Other commands:

```bash
npm run build                 # type-check and build
npx tsc --noEmit -p tsconfig.app.json
npm test                      # vitest
aws amplifygen3 local status
aws amplifygen3 local stop    # keeps data
```

Nothing here deploys to AWS. Cloud deployment (`aws amplifygen3 deploy`) is a separate, deliberate step.

## License

MIT. See `LICENSE`.
