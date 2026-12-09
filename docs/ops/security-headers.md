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