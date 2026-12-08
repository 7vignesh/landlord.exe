---
inclusion: always
---

# Hackathon project rules (permanent)

Project: handoverproof (working name), AWS Amplify Your Ideas Hackathon, tag `#daily-life-enhancement`.

1. **Free Tier only.** Every AWS resource must stay within the AWS Free Tier and the Amplify free tier, for a running cost of $0.00. Before adding any service, bucket, function, or integration, state its free-tier limit. Never create paid or billable resources (for example NAT gateways, provisioned databases, paid Web ACLs, extra domains) without the user's explicit approval. Do not run `aws amplifygen3 deploy` without the user's go-ahead.
2. **Zero-login demo.** The one-click "Unit 4B — Move-Out Checkout Simulation" demo workspace must always be reachable from the landing page with no login wall. Demo data is static and in-browser; it never needs a public table or an anonymous write grant.
3. **Deterministic, tested money logic.** All deposit deduction calculations live in pure TypeScript (no clock, randomness, network, or I/O), use integer cents, and are covered by `vitest` tests. A change to audit rules needs a test change in the same commit.
4. **Tier 1 and Tier 2 evidence stay distinct.** Tier 1 live captures (SHA-256 plus RFC 3161 timestamp, or the labelled hash-chain fallback) must never be displayed, stored, or worded the same as Tier 2 retroactive imports, which are always labelled `Retroactive / Self-Reported EXIF`. Use the constants in `src/lib/provenance.ts`; do not retype the labels.

Also: no GitHub remote or push, and no AWS cloud actions, unless the user asks. The audit output is arithmetic and evidence, not legal advice, and reports say so.
