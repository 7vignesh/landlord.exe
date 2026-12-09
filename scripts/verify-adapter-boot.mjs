// Boots the real, unpatched adapter launcher (.amplify/compute/default/index.js) the way
// Amplify does: AWS_LAMBDA_HTTP_ENDPOINT points at the port, and the server must start listening.
// Usage: node scripts/verify-adapter-boot.mjs
import { spawn } from 'node:child_process'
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
  // No network call to any time authority: the relay must refuse unauthenticated callers and report that none is configured.
  const health = await (await fetch(`${base}/api/health`)).json()
  if (health.ok !== true || health.timestamping !== false) throw new Error(`unexpected health: ${JSON.stringify(health)}`)
  const res = await fetch(`${base}/api/timestamp`, { method: 'POST', headers: { 'content-type': 'application/timestamp-query' }, body: new Uint8Array(40) })
  if (res.status !== 401) throw new Error(`/api/timestamp without a token returned HTTP ${res.status}, expected 401`)
  console.log(JSON.stringify({ health, timestampWithoutToken: res.status, launcherLog: log.join('').trim() }, null, 2))
} finally {
  child.kill()
}
