// Boots the real, unpatched adapter launcher (.amplify/compute/default/index.js) the way
// Amplify does: AWS_LAMBDA_HTTP_ENDPOINT points at the port, and the server must start listening.
// Usage: npx tsx scripts/verify-adapter-boot.mjs   (tsx: it imports TypeScript sources)
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const launcher = join(root, '.amplify', 'compute', 'default', 'index.js')
if (!existsSync(launcher)) throw new Error('Build the artifact first: npm run build:adapter')

const port = 3111
const child = spawn(process.execPath, [launcher], {
  cwd: join(root, '.amplify', 'compute', 'default'),
  env: {
    ...process.env,
    AWS_LAMBDA_HTTP_ENDPOINT: `127.0.0.1:${port}`,
    // Cloud-shaped config: not loopback, so no local MinIO/backend assumptions.
    AMPLIFY_BACKEND_URL: 'https://backend.example.com',
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: 'pk_test',
    BUCKET_NAME: 'cleardeposit-evidence-example',
    BUCKET_REGION: 'us-east-1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const log = []
child.stdout.on('data', (d) => log.push(String(d)))
child.stderr.on('data', (d) => log.push(String(d)))

const base = `http://127.0.0.1:${port}`
const deadline = Date.now() + 30_000
let healthy = false
while (Date.now() < deadline) {
  try {
    if ((await fetch(`${base}/api/health`)).ok) { healthy = true; break }
  } catch {
    // not listening yet
  }
  if (child.exitCode !== null) break
  await new Promise((r) => setTimeout(r, 500))
}
if (!healthy) {
  child.kill()
  throw new Error(`Adapter server never answered /api/health.\n${log.join('')}`)
}

try {
  const { buildTimeStampReq, randomNonce } = await import('../src/lib/tsa/request.ts')
  const { verifyTimestampResponse } = await import('../src/lib/tsa/response.ts')
  const hash = createHash('sha256').update('adapter-boot-check').digest('hex')
  const req = buildTimeStampReq(hash, randomNonce())
  const res = await fetch(`${base}/api/timestamp`, {
    method: 'POST',
    headers: { 'content-type': 'application/timestamp-query' },
    body: req.der,
  })
  if (res.status !== 200) throw new Error(`/api/timestamp returned HTTP ${res.status}: ${await res.text()}`)
  const tsr = new Uint8Array(await res.arrayBuffer())
  const check = verifyTimestampResponse(tsr, { sha256Hex: hash, nonceHex: req.nonceHex })
  if (!check.ok) throw new Error(`timestamp failed verification: ${JSON.stringify(check)}`)
  console.log(JSON.stringify({ health: '200', timestamp: `valid RFC 3161 (${res.headers.get('x-tsa-name')})`, launcherLog: log.join('').trim() }, null, 2))
} finally {
  child.kill()
}
