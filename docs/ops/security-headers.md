# Security headers

Checked 2026-12-10 with `curl -I` against the current production deployment (the pre-remediation build):

| Response | Headers present | Missing |
|---|---|---|
| `https://handoverproof.amplify.app/` (static, served by the platform CDN) | `Strict-Transport-Security: max-age=47304000`, `X-Content-Type-Options: nosniff` | `Content-Security-Policy`, `X-Frame-Options` / `frame-ancestors`, `Referrer-Policy` |
| `/api/health` (old build) | `nosniff`, `referrer-policy: no-referrer` | framing headers |

After this change is deployed:

- Every API response sends `cache-control: no-store`, `nosniff`, `referrer-policy: no-referrer`, `x-frame-options: DENY`, `content-security-policy: default-src 'none'; frame-ancestors 'none'` (`server/http.ts`, tested in `server/server.test.ts`).
- When this server serves the app itself (`SERVE_STATIC`, local production mode), it adds a full CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and a camera-only `Permissions-Policy`.
- The deployment manifest schema of the Node.js adapter (`deployment-specification.json`) has no field for custom static response headers, so the CDN's headers for the app cannot be set from this repository. As a fallback, `index.html` hides the page and breaks out when it is loaded inside a frame. This protects the share acknowledgement button against clickjacking in browsers that run scripts. It is weaker than a real `frame-ancestors` header. **Remaining limitation**: no CSP on the production app until the platform supports custom headers.
- Re-check with `docs/ops/prod-smoke.md` A5 and A5b after each deployment.
## Update 2026-12-11: Content Security Policy on the app

The production app now has a Content Security Policy, delivered as a `<meta http-equiv="Content-Security-Policy">` tag in `index.html` and added at build time by `scripts/csp.ts` through a Vite plugin (production builds only; dev keeps Vite's HMR).

- **What it allows:** `default-src 'self'`.
  - Scripts and styles: only the app's own files, plus the inline theme script, anti-frame script and anti-frame style, each by its SHA-256 hash.
  - Network (`connect-src`): the backend origin and the evidence bucket's origin.
  - Images: the bucket (presigned photo URLs), `blob:` (previews) and `data:`.
  - Everything else is closed: `object-src 'none'`, `base-uri 'none'`, `worker-src 'none'`, `form-action 'self'`.
- **What it never uses:** `'unsafe-inline'`, `'unsafe-eval'` or wildcard hosts.
- **Where the origins come from:** the build environment (`AMPLIFY_BACKEND_URL`, and `BUCKET_NAME`/`BUCKET_REGION` from the S3 integration), so no deployment-specific host is committed. A deployed build without a bucket fails rather than shipping a policy that would break uploads.
- **How it was tested:** the production build was served against the local backend and storage. The full Playwright suite (49 passed, 3 intentionally skipped), the browser smoke and a `securitypolicyviolation` listener on the landing page, demo, move-out, report, share, Verify and photo capture all showed no violations.
- **How it is enforced:** `scripts/check-built-spa.mjs` fails a build that lacks the tag, has an unsafe directive or a wildcard, misses the backend origin, or places the tag after a script.
- **Limits of a meta CSP:**
  - It cannot set `frame-ancestors` (ignored in meta tags). Framing stays covered by the anti-frame script, which is weaker than a header.
  - There is no violation reporting.
  - It does not protect responses that aren't HTML.

  A header-based CSP still needs the platform to support custom static headers.