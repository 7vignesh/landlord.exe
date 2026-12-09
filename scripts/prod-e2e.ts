// Production end-to-end validation with THROWAWAY accounts and SYNTHETIC files (docs/ops/prod-smoke.md B and B4).
// Needs the user's approval for the target. Creates two users and a few small objects; it does not delete them:
// cleanup is the purge-first procedure (docs/ops/account-deletion.md). Users are recorded in .smoke/prod-test-users.json.
//
//   npx tsx scripts/prod-e2e.ts https://handoverproof.amplify.app
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DeleteObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { chromium, expect, type Page } from '@playwright/test'

const SITE = process.argv[2] ?? 'https://handoverproof.amplify.app'
const aws = process.platform === 'win32' ? 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe' : 'aws'
const root = join(import.meta.dirname, '..')
const fixture = (n: string) => join(root, 'tests', 'fixtures', n)
const results: { name: string; status: 'PASSED' | 'FAILED'; detail?: string }[] = []
const check = (name: string, ok: boolean, detail = '') => {
  results.push({ name, status: ok ? 'PASSED' : 'FAILED', ...(ok ? {} : { detail }) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`)
}
const step = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn()
  } catch (e) {
    check(name, false, e instanceof Error ? e.message.split('\n')[0].slice(0, 300) : String(e))
  }
}
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(n - 4)])
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

// ---- Environment, read from the live deployment ----------------------------------------------------------
const dep = JSON.parse(execFileSync(aws, ['amplifygen3', 'deployment', 'get', '-e', 'production', '--output', 'json'], { encoding: 'utf8' }))
const vars = Object.fromEntries((dep.EnvironmentVariables as { Key: string; Value: string }[]).map((v) => [v.Key, v.Value]))
const BACKEND = vars.AMPLIFY_BACKEND_URL
const KEY = vars.AMPLIFY_BACKEND_PUBLISHABLE_KEY
const BUCKET = vars.BUCKET_NAME
console.log(`deployment ${dep.DeploymentId} (${dep.Status}), backend ${BACKEND}, bucket ${BUCKET}`)
const s3 = new S3Client({ region: vars.BUCKET_REGION ?? 'us-east-1' }) // read-only use: HeadObject, plus deletes of this run's own replays
const head = async (key: string) => {
  try {
    return await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key, ChecksumMode: 'ENABLED' }))
  } catch {
    return null
  }
}
const keyOf = (url: string) => decodeURIComponent(new URL(url).pathname).replace(/^\//, '').replace(new RegExp(`^${BUCKET}/`), '')

// ---- Throwaway users --------------------------------------------------------------------------------------
const stamp = Date.now()
const password = `Pw-${randomUUID()}`
const users = { a: `cd-prodtest-a-${stamp}@example.com`, b: `cd-prodtest-b-${stamp}@example.com` }
// Every run's users are appended, so cleanup finds all of them.
const usersFile = join(root, '.smoke', 'prod-test-users.json')
const earlier = (() => {
  try {
    return JSON.parse(readFileSync(usersFile, 'utf8')).users as string[]
  } catch {
    return []
  }
})()
writeFileSync(usersFile, JSON.stringify({ users: [...earlier, ...Object.values(users)], updatedAt: new Date().toISOString() }, null, 2))
async function signUp(email: string) {
  const c = createClient(BACKEND, KEY)
  const up = await c.auth.signUp.email({ email, password, name: email.split('@')[0] })
  if (up.error) throw new Error(`sign-up ${email}: ${up.error.message}`)
  const jwt = (await c.auth.getSession()).data?.session?.access_token as string
  return { c, jwt }
}
const A = await signUp(users.a)
const B = await signUp(users.b)
check('sign-up returns a session (email verification is off in amplify.jsonc)', Boolean(A.jwt && B.jwt))
const api = (jwt: string | undefined, method: string, path: string, body?: unknown) =>
  fetch(`${SITE}${path}`, { method, headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
async function workspace(c: typeof A.c, mode: 'protect' | 'dispute' = 'protect') {
  const w = (await c.from('workspaces').insert({ name: `Prod test ${mode} ${stamp}`, mode, lease_start: mode === 'protect' ? '2023-09-01' : null, lease_end: '2025-09-01', deposit_cents: 100000 }).select().single())
  if (w.error) throw new Error(w.error.message)
  const r = (await c.from('rooms').insert({ workspace_id: w.data.id, name: 'Kitchen' }).select().single()).data
  return { ws: w.data.id as string, room: r?.id as string }
}
async function upload(jwt: string, ws: string, data: Buffer, opts: { mime?: string; kind?: string } = {}) {
  const res = await api(jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: opts.mime ?? 'image/jpeg', bytes: data.length, sha256: sha(data), kind: opts.kind ?? 'photo' })
  const r = (await res.json()) as { reservationId: string; url: string; headers: Record<string, string> }
  return { status: res.status, ...r, key: res.status === 200 ? keyOf(r.url) : '' }
}
const put = (r: { url: string; headers: Record<string, string> }, data: Buffer) => fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })
const finalize = (jwt: string, reservationId: string, extra: Row) =>
  api(jwt, 'POST', '/api/evidence/finalize', { reservationId, phase: 'move_in', provenance: 'live_chain', capturedAtUtc: new Date().toISOString(), flags: [], tags: [], ...extra })

// ---- Auth: negative paths ---------------------------------------------------------------------------------
await step('auth', async () => {
  const bad = await createClient(BACKEND, KEY).auth.signIn.email({ email: users.a, password: 'wrong-password-123' })
  check('wrong password is refused', Boolean(bad.error))
  check('tenant API without a session is 401', (await api(undefined, 'POST', '/api/evidence/urls', { workspaceId: randomUUID() })).status === 401)
  check('forged bearer token is 401', (await api('a.b.c', 'POST', '/api/evidence/urls', { workspaceId: randomUUID() })).status === 401)
})

// ---- Real S3: staging, promotion, integrity -------------------------------------------------------------------
const P = await workspace(A.c)
let promotedId = ''
let promotedUrl: { url: string; headers: Record<string, string> } = { url: '', headers: {} }
let promotedData = Buffer.alloc(0)
await step('B4/B4e upload and promotion', async () => {
  const data = jpeg(4096)
  const r = await upload(A.jwt, P.ws, data)
  check('upload URL targets a tmp/ staging key only', r.status === 200 && r.key.startsWith(`tmp/${P.ws}/`), r.key)
  const pre = await fetch(r.url, { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': Object.keys(r.headers).join(',') } })
  check('S3 CORS preflight from the production origin is allowed', pre.ok && pre.headers.get('access-control-allow-origin') === SITE, `${pre.status} ${pre.headers.get('access-control-allow-origin')}`)
  check('PUT to staging succeeds', (await put(r, data)).ok)
  const staged = await head(r.key)
  check('staged object exists with SSE-S3', staged?.ServerSideEncryption === 'AES256')
  const fin = await finalize(A.jwt, r.reservationId, { roomId: P.room })
  const body = (await fin.json()) as Row
  check('finalize: 200, provenance live_chain (timestamping disabled)', fin.status === 200 && body.provenance === 'live_chain', JSON.stringify(body))
  const row = (await A.c.from('evidence_items').select('storage_key, sha256, bytes').eq('id', body.id).single()).data as Row
  const perm = await head(row.storage_key)
  check('permanent key is outside tmp/', !row.storage_key.startsWith('tmp/') && row.storage_key.startsWith(`${P.ws}/`))
  check('permanent object: exact length, SSE-S3, SHA-256 checksum equals the evidence hash', Number(perm?.ContentLength) === data.length && perm?.ServerSideEncryption === 'AES256' && perm?.ChecksumSHA256 === Buffer.from(sha(data), 'hex').toString('base64'), JSON.stringify({ len: perm?.ContentLength, sse: perm?.ServerSideEncryption, ck: perm?.ChecksumSHA256 }))
  check('staged copy removed after promotion', (await head(r.key)) === null)
  const urls = (await (await api(A.jwt, 'POST', '/api/evidence/urls', { workspaceId: P.ws })).json()) as { urls: Record<string, string> }
  const got = new Uint8Array(await (await fetch(urls.urls[body.id])).arrayBuffer())
  check('evidence downloads intact through a presigned GET', sha(got) === sha(data))
  promotedId = body.id
  promotedUrl = r
  promotedData = data
})

await step('B4b signed length', async () => {
  const data = jpeg(2048)
  const r = await upload(A.jwt, P.ws, data)
  const longer = await put(r, Buffer.concat([data, randomBytes(1024)]))
  check('real S3 refuses a body longer than the signed length', !longer.ok, `HTTP ${longer.status}`)
  const shorter = await put(r, data.subarray(0, 1024))
  check('real S3 refuses a body shorter than the signed length', !shorter.ok, `HTTP ${shorter.status}`)
  check('nothing was stored for the refused bodies', (await head(r.key)) === null)
  check('declaring more than 15 MB is refused', (await api(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: P.ws, mime: 'image/jpeg', bytes: 15 * 1024 * 1024 + 1, sha256: 'a'.repeat(64) })).status === 400)
})

await step('type, EXIF and token validation', async () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>' + 'x'.repeat(200))
  const r = await upload(A.jwt, P.ws, html)
  await put(r, html)
  const fin = await finalize(A.jwt, r.reservationId, { roomId: P.room })
  check('HTML declared as JPEG is rejected (422) and removed', fin.status === 422 && (await head(r.key)) === null, `HTTP ${fin.status}`)
  const stripped = readFileSync(fixture('exif-stripped.jpg'))
  const r2 = await upload(A.jwt, P.ws, stripped)
  await put(r2, stripped)
  const b2 = (await (await finalize(A.jwt, r2.reservationId, { roomId: P.room, provenance: 'retro_exif', capturedAtUtc: '2020-01-01T09:00:00.000Z', exifDateTimeOriginal: '2020-01-01T09:00:00' })).json()) as Row
  check('fabricated EXIF on a file without EXIF is stored as retro_manual + no_exif_date', b2.provenance === 'retro_manual' && b2.flags?.includes('no_exif_date'), JSON.stringify(b2))
  const dated = readFileSync(fixture('exif-dated.jpg'))
  const r3 = await upload(A.jwt, P.ws, dated)
  await put(r3, dated)
  const b3 = (await (await finalize(A.jwt, r3.reservationId, { roomId: P.room, provenance: 'retro_exif', capturedAtUtc: '2020-01-01T09:00:00.000Z', exifDateTimeOriginal: '2020-01-01T09:00:00' })).json()) as Row
  check('EXIF is taken from the file, a different claim is flagged', b3.provenance === 'retro_exif' && b3.flags?.includes('exif_claim_differs_from_file'), JSON.stringify(b3))
  const d4 = jpeg(1500)
  const r4 = await upload(A.jwt, P.ws, d4)
  await put(r4, d4)
  const b4 = (await (await finalize(A.jwt, r4.reservationId, { roomId: P.room, provenance: 'live_tsa', timestamp: { tsrBase64: 'AAAA' } })).json()) as Row
  check('a fabricated token gives live_chain + timestamp_not_verified, nothing stored', b4.provenance === 'live_chain' && b4.flags?.includes('timestamp_not_verified') && ((await A.c.from('timestamp_tokens').select('id').eq('evidence_item_id', b4.id)).data ?? []).length === 0, JSON.stringify(b4))
})

await step('Data API bypass', async () => {
  check('client cannot insert evidence directly', Boolean((await A.c.from('evidence_items').insert({ workspace_id: P.ws, room_id: P.room, phase: 'move_in', storage_key: `${P.ws}/forged`, sha256: 'a'.repeat(64), mime: 'image/jpeg', bytes: 1, provenance: 'live_tsa' }).select()).error))
  check('client cannot insert a timestamp token', Boolean((await A.c.from('timestamp_tokens').insert({ evidence_item_id: promotedId, tsa_name: 'DigiCert', tsa_url: 'x', tsr_base64: 'AAAA', gen_time: '2020-01-01T00:00:00Z', status: 'ok' }).select()).error))
  check('client cannot append to the hash chain', Boolean((await A.c.from('hash_chain').insert({ workspace_id: P.ws, evidence_item_id: promotedId, seq: 99, item_sha256: 'a'.repeat(64), captured_at: new Date().toISOString(), prev_hash: 'a'.repeat(64), chain_hash: 'b'.repeat(64) }).select()).error))
  check('client cannot change provenance', Boolean((await A.c.from('evidence_items').update({ provenance: 'live_tsa' }).eq('id', promotedId).select()).error))
  check('client cannot delete a workspace directly', Boolean((await A.c.from('workspaces').delete().eq('id', P.ws).select()).error))
})

await step('cross-account isolation', async () => {
  check('B reads none of A\'s workspaces', ((await B.c.from('workspaces').select('id').eq('id', P.ws)).data ?? []).length === 0)
  check('B reads none of A\'s evidence', ((await B.c.from('evidence_items').select('id').eq('workspace_id', P.ws)).data ?? []).length === 0)
  check('B cannot get upload URLs for A\'s workspace', (await api(B.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: P.ws, mime: 'image/jpeg', bytes: 10, sha256: 'a'.repeat(64) })).status === 404)
  check('B cannot get download URLs for A\'s workspace', (await api(B.jwt, 'POST', '/api/evidence/urls', { workspaceId: P.ws })).status === 404)
  check('B cannot delete A\'s evidence', (await api(B.jwt, 'DELETE', `/api/evidence/${promotedId}`)).status === 404)
  check('B cannot purge A\'s workspace', (await api(B.jwt, 'POST', `/api/workspaces/${P.ws}/purge`)).status === 404)
  check('B cannot add a room to A\'s workspace', Boolean((await B.c.from('rooms').insert({ workspace_id: P.ws, name: 'Injected' }).select()).error) || ((await B.c.from('rooms').insert({ workspace_id: P.ws, name: 'Injected' }).select()).data ?? []).length === 0)
})

await step('B4c quota', async () => {
  const Q = await workspace(A.c)
  const res = await Promise.all(Array.from({ length: 105 }, () => api(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: Q.ws, mime: 'image/jpeg', bytes: 1, sha256: randomBytes(32).toString('hex') })))
  const ok = res.filter((r) => r.status === 200).length
  const over = res.filter((r) => r.status === 413).length
  check('105 concurrent reservations: exactly 100 granted, 5 refused (413)', ok === 100 && over === 5, `${ok} ok, ${over} refused, others ${res.filter((r) => r.status !== 200 && r.status !== 413).map((r) => r.status).join(',')}`)
  check('purge releases the reservations', (await api(A.jwt, 'POST', `/api/workspaces/${Q.ws}/purge`, { deleteProperty: true })).status === 200)
})

// ---- B4d replay after delete and after purge ------------------------------------------------------------------
const replays: string[] = []
await step('B4d replay', async () => {
  const del = await api(A.jwt, 'DELETE', `/api/evidence/${promotedId}`)
  const perm = ((await A.c.from('evidence_items').select('id').eq('id', promotedId)).data ?? []).length
  check('delete evidence: 200 and the row is gone', del.status === 200 && perm === 0)
  const replay = await put(promotedUrl, promotedData)
  check('replaying the old upload URL after delete only writes staging', replay.ok && (await head(keyOf(promotedUrl.url))) !== null, `HTTP ${replay.status}`)
  replays.push(keyOf(promotedUrl.url))
  const R = await workspace(A.c)
  const data = jpeg(3000)
  const r = await upload(A.jwt, R.ws, data)
  await put(r, data)
  const b = (await (await finalize(A.jwt, r.reservationId, { roomId: R.room })).json()) as Row
  const permKey = ((await A.c.from('evidence_items').select('storage_key').eq('id', b.id).single()).data as Row).storage_key as string
  check('purge: 200', (await api(A.jwt, 'POST', `/api/workspaces/${R.ws}/purge`)).status === 200)
  check('purged permanent object is gone', (await head(permKey)) === null)
  const rp = await put(r, data)
  check('replay after purge only writes staging; the permanent key stays absent', rp.ok && (await head(permKey)) === null && (await head(r.key)) !== null)
  replays.push(r.key)
})
await step('staging cleanup observed', async () => {
  // The sweep runs on evidence requests (at most once a minute per instance) and on a timer. Nudge it with cheap
  // reservation requests and watch the replayed staging objects disappear. Bounded: at most 6 minutes.
  const W = await workspace(A.c)
  const start = Date.now()
  let left = replays.length
  while (Date.now() - start < 6 * 60_000) {
    await api(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: W.ws, mime: 'image/jpeg', bytes: 1, sha256: randomBytes(32).toString('hex') })
    left = (await Promise.all(replays.map(head))).filter(Boolean).length
    if (left === 0) break
    await new Promise((r) => setTimeout(r, 65_000))
  }
  check(`replayed staging objects removed by the sweep (${Math.round((Date.now() - start) / 1000)} s)`, left === 0, `${left} still present`)
  await api(A.jwt, 'POST', `/api/workspaces/${W.ws}/purge`, { deleteProperty: true })
})

// ---- Sharing ----------------------------------------------------------------------------------------------------
await step('sharing', async () => {
  const S = await workspace(A.c)
  const tok = () => randomBytes(32).toString('base64url')
  const h = (t: string) => createHash('sha256').update(t).digest('hex')
  const t1 = tok()
  const t2 = tok()
  for (const t of [t1, t2]) await A.c.from('share_links').insert({ workspace_id: S.ws, token_hash: h(t), expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select()
  const snap = (await (await fetch(`${SITE}/api/share/${t1}`)).json()) as Row
  check('anonymous share link opens a read-only snapshot', typeof snap.snapshotSha256 === 'string')
  check('acknowledgement with a stale digest is refused (409)', (await fetch(`${SITE}/api/share/${t1}/acknowledge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ snapshotSha256: 'f'.repeat(64) }) })).status === 409)
  const acks = await Promise.all(Array.from({ length: 4 }, () => fetch(`${SITE}/api/share/${t1}/acknowledge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ snapshotSha256: snap.snapshotSha256 }) })))
  const events = ((await A.c.from('share_events').select('kind').eq('kind', 'acknowledged')).data ?? []).length
  check('4 concurrent acknowledgements: all 200, exactly one recorded', acks.every((a) => a.status === 200) && events === 1, `events ${events}`)
  check('a link beyond 31 days is refused by the database', Boolean((await A.c.from('share_links').insert({ workspace_id: S.ws, token_hash: h(tok()), expires_at: '9999-01-01T00:00:00Z' }).select()).error))
  const t3 = tok()
  await A.c.from('share_links').insert({ workspace_id: S.ws, token_hash: h(t3), expires_at: new Date(Date.now() + 4000).toISOString() }).select()
  await new Promise((r) => setTimeout(r, 5000))
  check('an expired link returns 404', (await fetch(`${SITE}/api/share/${t3}`)).status === 404)
  const { revokeAllShareLinks } = await import('../src/lib/repo/shareLinks')
  await revokeAllShareLinks(A.c, S.ws)
  check('revoke-all disables every link of the property', (await fetch(`${SITE}/api/share/${t1}`)).status === 404 && (await fetch(`${SITE}/api/share/${t2}`)).status === 404)
  await api(A.jwt, 'POST', `/api/workspaces/${S.ws}/purge`, { deleteProperty: true })
})

// ---- Browser: real UI from the production origin ----------------------------------------------------------------
const browser = await chromium.launch({ channel: 'msedge' })
async function ui(viewport: { width: number; height: number }, label: string, fn: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ baseURL: SITE, viewport, acceptDownloads: true })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await fn(page)
    check(`[${label}] no uncaught page errors`, errors.length === 0, errors.join(' | '))
  } catch (e) {
    check(`[${label}] browser flow`, false, e instanceof Error ? e.message.split('\n')[0].slice(0, 300) : String(e))
  } finally {
    await context.close()
  }
}
/** Waits (auto-retrying) for the exact text; false, with the last text seen, if it never appears. */
const expectText = async (page: Page, testId: string, text: string) => {
  try {
    await expect(page.getByTestId(testId)).toHaveText(text, { timeout: 30_000 })
    return true
  } catch {
    console.log(`      ${testId}: "${(await page.getByTestId(testId).innerText().catch(() => '?')).trim()}"`)
    return false
  }
}
const visible = (loc: ReturnType<Page['getByRole']>) => expect(loc).toBeVisible({ timeout: 30_000 }).then(() => true, () => false)
await ui({ width: 1280, height: 800 }, 'desktop', async (page) => {
  await page.goto('/properties')
  await page.waitForURL(/\/signin\?next=/)
  check('[desktop] protected route redirects to sign-in', true)
  await page.getByLabel('Email').fill(users.a)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/properties$/)
  await page.reload()
  check('[desktop] sign-in, and the session survives a reload', await visible(page.getByRole('heading', { name: 'My Properties' })))

  // Protect: a real browser capture from the production origin (CORS, signed length, staging, promotion).
  await page.getByRole('link', { name: 'Moving in' }).click()
  await page.getByLabel('Which place?').fill(`Prod UI flat ${stamp}`)
  await page.getByLabel('Move-in date').fill('2023-09-01')
  await page.getByLabel('Lease end or expected move-out').fill('2025-09-01')
  await page.getByLabel(/Security deposit paid/).fill('90000')
  await page.getByRole('button', { name: 'Start documenting' }).click()
  await page.waitForURL(/\/property\/[0-9a-f-]{36}\/baseline$/)
  const deep = page.url()
  await page.getByRole('button', { name: /Live capture \(Tier 1\)/ }).click()
  await page.locator('#live-file').setInputFiles(fixture('wall-baseline.jpg'))
  await page.getByLabel('What is shown (fixture)').fill('Living wall')
  await page.getByRole('button', { name: /Hash, timestamp and save/ }).click()
  await page.getByTestId('capture-result').waitFor({ timeout: 60_000 })
  const expected = sha(readFileSync(fixture('wall-baseline.jpg')))
  check('[desktop] live capture from the production origin is sealed and saved', (await page.getByTestId('capture-hash').innerText()).trim() === expected)
  check('[desktop] capture labelled as hash chain (no outside time)', (await page.getByTestId('capture-result').innerText()).includes('SHA-256 + hash chain'))
  await page.getByRole('button', { name: 'Done' }).click()
  await page.goto(deep)
  check('[desktop] deep link refresh keeps the property and its photo', await expect(page.getByTestId('fixture-card')).toHaveCount(1, { timeout: 30_000 }).then(() => true, () => false))

  // Share from the UI, landlord view in a fresh context, acknowledgement, revoke.
  await page.getByRole('link', { name: /^Report/ }).click()
  await page.getByRole('button', { name: 'Create share link' }).click()
  const link = await page.getByLabel('Read-only landlord share link').inputValue()
  const landlordCtx = await browser.newContext({ baseURL: SITE })
  const landlord = await landlordCtx.newPage()
  await landlord.goto(link)
  await landlord.getByTestId('share-notice').waitFor({ timeout: 30_000 })
  check('[desktop] landlord view opens without an account, no edit controls', (await landlord.getByRole('button', { name: /Add claim|Purge|Live capture|Create share link/ }).count()) === 0)
  await landlord.getByRole('button', { name: 'Acknowledge viewing this packet' }).click()
  check('[desktop] acknowledgement wording', await expectText(landlord, 'share-status-label', 'Receipt acknowledged through the link (identity not verified) (UTC)'))
  await landlordCtx.close()
  await page.getByRole('button', { name: /^Revoke/ }).click()
  await page.getByRole('button', { name: 'Confirm revoke' }).click()
  await expectText(page, 'share-status-label', 'Link revoked (UTC)')
  check('[desktop] revoked link returns 404', (await fetch(link.replace('/share/', '/api/share/'))).status === 404)

  // Dispute: no move-in photos, a private document, a charge, export, independent verification.
  await page.goto('/properties')
  await page.getByRole('link', { name: 'Review deductions' }).click()
  await page.getByLabel('Which place?').fill(`Prod UI dispute ${stamp}`)
  await page.getByLabel(/Security deposit paid/).fill('50000')
  await page.getByLabel('Move-out date').fill('2025-08-31')
  await page.getByRole('button', { name: 'Start reviewing' }).click()
  await page.waitForURL(/\/property\/[0-9a-f-]{36}\/audit$/)
  await page.getByRole('button', { name: 'Add claim' }).click()
  await page.getByLabel('What is the charge for?').fill('Carpet replacement')
  await page.getByLabel('Type of work').selectOption({ label: 'Carpet' })
  await page.getByLabel(/Amount claimed/).fill('20000')
  await page.getByRole('button', { name: 'Add claim and audit' }).click()
  const card = page.getByTestId('claim-card').filter({ hasText: 'Carpet replacement' })
  await card.waitFor()
  check('[desktop] dispute charge waits for an invoice (documentation_pending)', (await card.getAttribute('data-status')) === 'documentation_pending')
  check('[desktop] refund shown as a range', (await page.getByTestId('stat-refund').innerText()).replace(/\s+/g, '').includes('to'))
  await page.getByRole('link', { name: /^Evidence/ }).click()
  await page.getByRole('button', { name: 'Add document' }).click()
  await page.getByLabel('What is it?').selectOption({ label: 'Deduction statement from the landlord' })
  await page.getByLabel(/^File/).setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% synthetic production test statement\n') })
  await page.getByRole('button', { name: /Save document/ }).click()
  await page.getByTestId('document-row').waitFor({ timeout: 30_000 })
  check('[desktop] document upload from production; private by default', (await page.getByTestId('document-row').innerText()).includes('Private'))
  await page.getByRole('link', { name: /^Report/ }).click()
  const download = page.waitForEvent('download')
  await page.getByTestId('export-bundle').click()
  const file = await download
  check('[desktop] export is marked UNANCHORED', /UNANCHORED\.zip$/.test(file.suggestedFilename()), file.suggestedFilename())
  const path = await file.path()
  // The page loads its own code, fonts and session. What must not happen is the bundle (or anything) being sent.
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.method() !== 'HEAD') sent.push(`${r.method()} ${r.url()}`)
    else if (r.postDataBuffer()?.length) sent.push(`body ${r.url()}`)
  })
  await page.goto('/verify')
  await page.waitForLoadState('networkidle')
  await page.getByTestId('verify-input').setInputFiles(path)
  check('[desktop] exported bundle: "Intact, but not anchored"', await expectText(page, 'axis-integrity-status', 'Intact, but not anchored'))
  check('[desktop] exported bundle: figures reproduced and bound to the manifest', await expectText(page, 'axis-repro-status', 'Figures reproduced'))
  check('[desktop] exported bundle: not presented as independently timestamped', await expectText(page, 'axis-time-status', 'No independent timestamps'))
  check('[desktop] private document not exported', (await page.getByTestId('verify-item').count()) === 0)
  check('[desktop] verifying sent nothing from this browser (no POST/PUT, no request body)', sent.length === 0, sent.join(' '))
  // Tampering: change one byte of a file inside the bundle.
  const zip = readFileSync(path)
  const at = zip.indexOf(Buffer.from('audit/result.json')) + 200
  zip[at] ^= 0x01
  writeFileSync(join(root, '.smoke', 'prod-tampered.zip'), zip)
  await page.goto('/verify')
  await page.getByTestId('verify-input').setInputFiles(join(root, '.smoke', 'prod-tampered.zip'))
  check('[desktop] tampered export: "Changed or damaged"', await expectText(page, 'axis-integrity-status', 'Changed or damaged'))

  await page.getByRole('button', { name: /Sign out|Sign Out/ }).first().click().catch(() => undefined)
  await page.goto('/properties')
  await page.waitForURL(/\/signin/, { timeout: 15_000 }).then(() => check('[desktop] sign-out ends the session', true)).catch(() => check('[desktop] sign-out ends the session', false, page.url()))
})
await ui({ width: 390, height: 844 }, 'mobile', async (page) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Launch Live Move-Out Demo (Unit 4B)' }).first().click()
  await page.waitForURL(/\/property\/demo-unit-4b/)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check('[mobile] zero-login Unit 4B demo opens with no horizontal overflow', overflow <= 0, `overflow ${overflow}px`)
  await page.goto('/verify')
  await page.getByRole('button', { name: 'genuine sample' }).click()
  check('[mobile] genuine demo sample: demonstration-only headline', await expectText(page, 'axis-integrity-status', 'Demonstration only — not independently timestamped'))
  await page.goto('/verify')
  await page.getByRole('button', { name: 'tampered sample' }).click()
  check('[mobile] tampered demo sample: "Changed or damaged"', await expectText(page, 'axis-integrity-status', 'Changed or damaged'))
})
await browser.close()

writeFileSync(join(root, '.smoke', 'prod-e2e-results.json'), JSON.stringify({ at: new Date().toISOString(), deployment: dep.DeploymentId, results }, null, 2))
const failed = results.filter((r) => r.status === 'FAILED')
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Users to purge: ${Object.values(users).join(', ')}`)
process.exitCode = failed.length ? 1 : 0
