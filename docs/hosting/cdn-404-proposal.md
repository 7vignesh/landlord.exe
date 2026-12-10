# Proposal: serve the in-app 404 page for unknown routes on production

Status: **proposal only, not applied.** It needs your approval and a `preview` deploy before production.

## What happens today

- The app's own 404 page ("This page disappeared. Hopefully your deposit didn't.") renders for any unknown path once `index.html` has loaded. You see it in local dev and after in-app navigation.
- On production, a direct visit to a path not listed in `amplify.jsonc` `routes` (for example `https://handoverproof.amplify.app/nope`) gets the CDN's plain-text `Not Found`. The SPA never loads.
- `spa_fallback: "/index.html"` is already in `amplify.jsonc` but has no effect for this app. The build goes through the Node.js adapter (`scripts/build-adapter.mjs`), and its `deployment-manifest.json` has only two routes: `^/api(?:/.*)?$` to compute and `^/.*$` to static, with no SPA fallback. The comment in `amplify.jsonc` already notes this, and the production check in the earlier UI audit (`error-unknown-route-production-cdn-404.png`) confirms it.

## Smallest safe change

Hosting `routes` are matched before built files, and `:name` matches exactly one path segment. So `/:page` catches every single-segment path. To keep it from catching real files, every built file at the site root is listed first as a rewrite to itself. The first match wins.

```diff
   "routes": {
     "/signin": { "to": "/index.html" },
     "/properties": { "to": "/index.html" },
     "/share/:token": { "to": "/index.html" },
     "/start/:mode": { "to": "/index.html" },
     "/verify": { "to": "/index.html" },
     "/property/:id": { "to": "/index.html" },
-    "/property/:id/:section": { "to": "/index.html" }
+    "/property/:id/:section": { "to": "/index.html" },
+    // Root-level built files are listed first so "/:page" below can never answer them with HTML.
+    // Keep this list in step with the files at the top of dist/ (today: favicon.svg, icons.svg, index.html).
+    "/favicon.svg": { "to": "/favicon.svg" },
+    "/icons.svg": { "to": "/icons.svg" },
+    "/index.html": { "to": "/index.html" },
+    // Any other single-segment path loads the SPA, which shows its branded 404 page.
+    "/:page": { "to": "/index.html" }
   },
```

## What it affects and what it does not

| Request | Before | After |
|---|---|---|
| `/nope`, `/pricing`, any other unknown single-segment path | CDN `Not Found` (404) | SPA loads and shows the branded 404 page (HTTP 200) |
| `/`, `/signin`, `/verify`, `/share/:token`, `/property/...` | SPA | unchanged (earlier routes win) |
| `/favicon.svg`, `/icons.svg`, `/index.html` | file | unchanged (explicit self-rewrites win) |
| `/assets/*.js`, `/assets/*.css`, fonts | file | unchanged (two segments; `/:page` does not match) |
| `/trust/cleardeposit-demonstration-root.pem` | file | unchanged (two segments) |
| `/samples/*.zip`, `/demo/*.svg` | file | unchanged (two segments) |
| `/api/...` (all API endpoints) | compute | unchanged (two or more segments) |
| bare `/api` (no endpoint uses it) | compute JSON 404 | SPA 404 page. The API has no route at `/api` itself, so no client is affected. |
| unknown multi-segment paths, e.g. `/a/b` | CDN `Not Found` | unchanged. A catch-all for these would also catch `/assets/*`, so they keep the CDN 404 |

Limitations:
- The branded page is served with **HTTP 200**: a "soft 404". Hosting rewrites cannot set the status code, and the SPA cannot change it after loading. Search engines may index unknown URLs as pages. `index.html` can carry `<meta name="robots" content="noindex">` only for the 404 view if needed.
- Any new file added at the root of `public/` needs its own self-rewrite line above `/:page`, or it would be served as HTML. A short check could enforce this: compare `dist/*` file names with the routes in `amplify.jsonc` during `npm run build`.
- The route count goes from 7 to 11 (the limit is 100).

## How to check it before production (after approval)

1. Apply the diff and deploy to the `preview` environment only.
2. `curl -sI <preview-url>/nope`: 200, `content-type: text/html`.
3. `curl -sI <preview-url>/favicon.svg`: `image/svg+xml`. Check `/icons.svg` the same way.
4. `curl -sI <preview-url>/trust/cleardeposit-demonstration-root.pem`: the certificate, unchanged fingerprint.
5. `curl -sI <preview-url>/samples/unit-4b-sample-bundle.zip`: `application/zip`.
6. `curl -s <preview-url>/api/health` (or another known endpoint): JSON, unchanged. Also check that `/api/share/<bad-token>` still returns the JSON 404.
7. Open `/nope` in a browser and confirm the branded 404 page appears.
8. Only then consider production.
