// Checks the BUILT frontend (dist/ and the adapter's .amplify manifest), not the API:
//  - the SPA bundle contains the backend URL and publishable key it was built for (or is an explicit demo-only build);
//  - every client-side route has a rewrite to index.html, so deep links do not 404 on the CDN;
//  - index.html loads only local scripts.
//   node scripts/check-built-spa.mjs [expectedBackendUrl]
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const expected = process.argv[2] ?? process.env.AMPLIFY_BACKEND_URL
const problems = []
const assets = join(root, 'dist', 'assets')
if (!existsSync(assets)) throw new Error('Build first (npm run build:adapter).')
const js = readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n')
const demoOnly = process.env.CLEARDEPOSIT_DEMO_ONLY === '1'
if (!demoOnly) {
  if (!expected) problems.push('no expected backend URL given (argument or AMPLIFY_BACKEND_URL)')
  else if (!js.includes(JSON.stringify(expected).slice(1, -1))) problems.push(`the SPA bundle does not contain the backend URL ${expected}`)
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY
  if (key && !js.includes(key)) problems.push('the SPA bundle does not contain the publishable key')
}
const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) if (/^https?:/.test(m[1])) problems.push(`index.html loads a remote script ${m[1]}`)

const manifestPath = join(root, '.amplify', 'deployment-manifest.json')
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const text = JSON.stringify(manifest.routes ?? [])
  const config = readFileSync(join(root, 'amplify.jsonc'), 'utf8')
  for (const route of ['/signin', '/properties', '/verify', '/share/:token', '/property/:id', '/start/:mode']) {
    if (!config.includes(`"${route}"`)) problems.push(`amplify.jsonc has no rewrite for ${route}`)
  }
  if (!text.includes('/api')) problems.push('the deployment manifest has no /api route to the server')
} else problems.push('no .amplify/deployment-manifest.json (run npm run build:adapter)')

console.log(`built SPA: ${demoOnly ? 'demo-only build' : `backend ${expected ?? '(unknown)'}`}`)
if (problems.length) {
  for (const p of problems) console.log(`  FAIL: ${p}`)
  process.exit(1)
}
console.log('  OK')