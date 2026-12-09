// Read-only production smoke check. Makes GET requests (and one unauthenticated POST that must be refused);
// creates nothing, signs in as nobody, writes nothing.
//
//   node scripts/prod-smoke.mjs [baseUrl]        (default https://handoverproof.amplify.app)
//
// Exits 1 on any failure. For the browser checks (demo, Verify page, mobile overflow) run scripts/smoke.mjs too.
const base = (process.argv[2] ?? 'https://handoverproof.amplify.app').replace(/\/$/, '')
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`)
}

async function get(path, init) {
  const res = await fetch(base + path, { redirect: 'manual', ...init })
  return { res, text: await res.text() }
}

// 1. Every SPA route returns the app shell (each must be listed in amplify.jsonc "routes").
for (const path of ['/', '/signin', '/properties', '/verify', '/start/protect', '/start/dispute', '/property/demo-unit-4b/baseline', '/property/demo-unit-4b/report', `/share/${'a'.repeat(43)}`]) {
  const { res, text } = await get(path)
  check(`GET ${path} -> SPA shell`, res.status === 200 && text.includes('<div id="root">'), `HTTP ${res.status}`)
}

// 2. API behaviour.
{
  const { res, text } = await get('/api/health')
  let body = {}
  try {
    body = JSON.parse(text)
  } catch {
    // not JSON
  }
  check('GET /api/health is ok', res.status === 200 && body.ok === true, text.slice(0, 80))
  console.log(`      timestamping configured: ${body.timestamping}`)
  check('API responses are no-store and nosniff', res.headers.get('cache-control') === 'no-store' && res.headers.get('x-content-type-options') === 'nosniff')
}
{
  const { res } = await get('/api/nope')
  check('unknown API route is 404', res.status === 404)
}
{
  const { res } = await get('/api/evidence/upload-url', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  check('tenant routes refuse a visitor without a session', res.status === 401, `HTTP ${res.status}`)
}
{
  const { res } = await get('/api/timestamp', { method: 'POST', headers: { 'content-type': 'application/timestamp-query' }, body: new Uint8Array(40) })
  check('the timestamp relay refuses a visitor without a session', res.status === 401, `HTTP ${res.status}`)
}
{
  const { res, text } = await get('/api/share/not-a-real-token')
  check('a malformed share token is 404 JSON without internals', res.status === 404 && text.startsWith('{') && !/stack|Error:/.test(text))
}

// 3. Static assets.
{
  const { res } = await get('/samples/unit-4b-sample-bundle.zip')
  check('sample bundle is served', res.status === 200)
  const pem = await get('/trust/cleardeposit-demonstration-root.pem')
  check('demonstration root is published', pem.res.status === 200 && pem.text.includes('BEGIN CERTIFICATE'))
}

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed against ${base}`)
process.exit(failed ? 1 : 0)
