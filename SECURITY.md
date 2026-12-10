# Security policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's private vulnerability reporting: the repository's **Security** tab, then **Report a vulnerability**. Do not open a public issue for a vulnerability, and do not include real tenant data or credentials in a report.

Include:
- what is affected (route, screen, bundle format, verifier);
- steps to reproduce with synthetic data;
- the impact you expect.

This is a small hackathon project maintained on a best-effort basis. There is no bug bounty.

## Scope

In scope:
- the web app at https://handoverproof.amplify.app and its API routes under `/api/`;
- tenant isolation (row level security), evidence storage and presigned URLs;
- share links and acknowledgements;
- the evidence bundle format and the browser verifier (for example a bundle that verifies as intact when it was altered, or a demonstration or unverifiable timestamp shown as independently trusted);
- the financial engine's determinism.

Out of scope:
- denial-of-service and volumetric testing;
- testing against other users' data;
- social engineering;
- findings that need a compromised device.

Testing against the live app must use your own throwaway accounts and synthetic files only.

## Security model in brief

- **Tenant isolation:** every table has row level security. The API checks ownership before issuing upload or download URLs, deleting evidence or purging.
- **Evidence integrity:** files are fingerprinted (SHA-256) in the browser.
  - Uploads go to `tmp/` staging keys with a signed length and checksum.
  - The server promotes an object to its permanent key only after checking its size and hash.
  - Storage is private, with SSE-S3.
- **Time evidence:** an RFC 3161 token is accepted only after it is validated against pinned production roots. None are configured in production yet. Demonstration tokens are always labelled as simulated, and self-reported dates are always labelled as such.
- **Verification** runs offline in the browser, and trust comes only from pinned roots. Certificate revocation is not checked; every result says so.
- **Browser hardening:**
  - a strict Content Security Policy (meta tag, no unsafe directives) and an anti-framing guard;
  - API JSON responses are `no-store`, `nosniff`, `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
- **Operations:** production is deployed with a scoped, short-lived IAM Identity Center role, never root, under the rules in [AGENTS.md](AGENTS.md).

## Known limitations

These are listed in the README under *Known limitations*:
- no independent timestamp authority yet;
- no revocation checking;
- process-local rate limits;
- a meta-tag CSP without `frame-ancestors`;
- the CDN's default 404 page for unknown URLs.
