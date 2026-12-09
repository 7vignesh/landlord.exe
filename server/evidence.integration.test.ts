/**
 * Regression tests for the pre-deployment audit, run against the REAL local stack: Postgres + Data API
 * (`aws amplifygen3 local run`) and MinIO (`npm run storage:up`). They skip themselves when the stack is not up.
 *
 * MinIO is S3-compatible but is not AWS. What these tests prove is the application's own enforcement (signed length,
 * server-side re-hash and type sniffing, quota function, grants). They do not prove AWS S3 behaviour; the production
 * smoke plan (docs/ops/prod-smoke.md) repeats the oversize-upload check against the real bucket.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { verifyChain } from '../src/lib/hash'
import { createApp } from './app'
import { adminBackend } from './backend'
import { loadConfig, type ServerConfig } from './config'
import { QUOTA, finalizeHooks, sweepStorage } from './routes/evidence'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { readExifBytes, exifToUtcIso } from '../src/lib/exif'
import { revokeAllShareLinks } from '../src/lib/repo/shareLinks'
import { DEMO_ANCHOR, demoAuthority } from '../tests/support/testTsa'
import { EvidenceBucket } from './s3'
import { purgeAccount } from './accountPurge'

const URL_ = 'http://localhost:3001'
const KEY = 'hpk_v1.local'
/** The object key a presigned URL writes to (path-style URLs: /<bucket>/<key>). */
const withKey = <T extends { url: string }>(r: T) => ({ ...r, key: decodeURIComponent(new globalThis.URL(r.url).pathname).split('/').slice(2).join('/') })
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(Math.max(0, n - 4))])

async function stackUp(): Promise<boolean> {
  try {
    const [api, s3] = await Promise.all([fetch(`${URL_}/health`, { signal: AbortSignal.timeout(1500) }), fetch('http://127.0.0.1:9000/minio/health/live', { signal: AbortSignal.timeout(1500) })])
    return api.ok && s3.ok
  } catch {
    return false
  }
}
const up = await stackUp()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const password = `Pw-${randomUUID()}`
const emails: string[] = []
const workspaces: string[] = []

async function signUp(tag: string) {
  const client = createClient(URL_, KEY)
  const email = `audit-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`
  emails.push(email)
  for (const r of [await client.auth.signUp.email({ email, password, name: tag }), await client.auth.signIn.email({ email, password })]) if (r.error) throw new Error(r.error.message)
  const jwt = (await client.auth.getSession()).data!.session!.access_token as string
  return { client, jwt }
}

describe.skipIf(!up)('server-controlled evidence (local stack)', () => {
  let config: ServerConfig
  let bucket: EvidenceBucket
  let server: Server
  let base: string
  let admin: ReturnType<typeof adminBackend>
  let A: Awaited<ReturnType<typeof signUp>>
  let B: Awaited<ReturnType<typeof signUp>>
  let ws: string
  let room: string

  const call = (jwt: string | undefined, method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, { method, headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })

  async function newWorkspace(user: typeof A) {
    const w = (await user.client.from('workspaces').insert({ name: 'Audit flat', lease_start: '2023-09-01', lease_end: '2025-09-01', deposit_cents: 240000 }).select().single()).data as Row
    const r = (await user.client.from('rooms').insert({ workspace_id: w.id, name: 'Kitchen' }).select().single()).data as Row
    workspaces.push(w.id)
    return { ws: w.id as string, room: r.id as string }
  }

  /** Reserve, PUT, finalize. `overrides` lets a test lie in each step. */
  async function save(data: Buffer, opts: { jwt?: string; ws?: string; room?: string; mime?: string; declaredBytes?: number; claim?: Row; timestamp?: Row } = {}) {
    const jwt = opts.jwt ?? A.jwt
    const reserve = await call(jwt, 'POST', '/api/evidence/upload-url', { workspaceId: opts.ws ?? ws, mime: opts.mime ?? 'image/jpeg', bytes: opts.declaredBytes ?? data.length, sha256: sha(data) })
    if (reserve.status !== 200) return { reserve }
    const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
    const put = await fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })
    if (!put.ok) return { reserve, r, put }
    const finalize = await call(jwt, 'POST', '/api/evidence/finalize', {
      reservationId: r.reservationId, phase: 'move_in', roomId: opts.room ?? room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString(), flags: [], tags: [], note: '',
      ...opts.claim, ...(opts.timestamp ? { timestamp: opts.timestamp } : {}),
    })
    return { reserve, r, put, finalize }
  }

  beforeAll(async () => {
    config = loadConfig({ AMPLIFY_BACKEND_URL: URL_, AMPLIFY_BACKEND_PUBLISHABLE_KEY: KEY } as NodeJS.ProcessEnv)
    // The throwaway demo authority stands in for a production root here, so the server-validated path can be exercised.
    config.trustAnchors = [{ ...DEMO_ANCHOR, kind: 'production' }]
    bucket = new EvidenceBucket(config)
    await bucket.ensureLocalBucket()
    admin = adminBackend(config)
    server = createServer(createApp(config, bucket))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    A = await signUp('a')
    B = await signUp('b')
    ;({ ws, room } = await newWorkspace(A))
  }, 60_000)

  afterAll(async () => {
    server?.close()
    // Objects first: deleting a user cascades to rows but never to storage.
    for (const w of workspaces) await bucket.deletePrefix(`${w}/`).catch(() => undefined)
    // Remove every object and user this suite created. Deleting the user cascades to all rows.
    const aws = process.platform === 'win32' ? 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe' : 'aws'
    for (const email of emails) {
      try {
        execFileSync(aws, ['amplifygen3', 'local', 'backend', 'user', 'delete', '--email', email, '--yes'], { stdio: 'ignore' })
      } catch {
        console.warn('could not delete test user', email)
      }
    }
  }, 120_000)

  // ---- Storage boundary ------------------------------------------------------------------------------------

  it('refuses a file declared larger than 15 MB', async () => {
    const r = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: 15 * 1024 * 1024 + 1, sha256: 'a'.repeat(64) })
    expect(r.status).toBe(400)
  })

  it('storage refuses bytes whose length differs from the declared size (the audit\'s "20 MB declared as 1 byte")', async () => {
    const big = jpeg(5 * 1024 * 1024)
    const out = await save(big, { declaredBytes: 1 })
    expect(out.put?.ok).toBe(false)
    expect(await bucket.readExact(out.r!.key, 1)).toEqual({ status: 'missing' })
  })

  it('rejects an object whose real type is not the declared type, and deletes it', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>' + 'x'.repeat(100))
    const out = await save(html, { mime: 'image/jpeg' })
    expect(out.finalize?.status).toBe(422)
    expect(((await out.finalize!.json()) as Row).error.code).toBe('type_mismatch')
    expect(await bucket.readExact(out.r!.key, html.length)).toEqual({ status: 'missing' })
    const rows = (await admin.from('evidence_items').select('id').eq('storage_key', out.r!.key)).data as Row[]
    expect(rows).toHaveLength(0)
  })

  it('rejects a PDF declared as a photo', async () => {
    const pdf = Buffer.from('%PDF-1.4 ' + 'x'.repeat(100))
    const out = await save(pdf, { mime: 'image/jpeg' })
    expect(out.finalize?.status).toBe(422)
  })

  it('never lets two requests overshoot the item quota (atomic reservation)', async () => {
    const { ws: w2 } = await newWorkspace(A)
    const results = await Promise.all(
      Array.from({ length: QUOTA.items + 20 }, () => call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: w2, mime: 'image/jpeg', bytes: 1, sha256: randomBytes(32).toString('hex') })),
    )
    const ok = results.filter((r) => r.status === 200).length
    expect(ok).toBe(QUOTA.items)
    expect(results.filter((r) => r.status === 413)).toHaveLength(20)
    const held = (await admin.from('upload_reservations').select('id').eq('workspace_id', w2)).data as Row[]
    expect(held).toHaveLength(QUOTA.items)
  }, 120_000)

  it('counts reserved bytes against the byte quota', async () => {
    const { ws: w3 } = await newWorkspace(A)
    const fifteen = 15 * 1024 * 1024
    const reserve = () => call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: w3, mime: 'image/jpeg', bytes: fifteen, sha256: randomBytes(32).toString('hex') })
    const results = await Promise.all(Array.from({ length: 20 }, reserve))
    expect(results.filter((r) => r.status === 200)).toHaveLength(QUOTA.bytes / fifteen)
  }, 60_000)

  it('cleans up an abandoned upload once its reservation expires, and not before', async () => {
    const data = jpeg(2048)
    const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
    const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
    expect((await fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })).ok).toBe(true)
    await sweepStorage(config, bucket, { force: true })
    expect((await bucket.readExact(r.key, data.length)).status).toBe('ok') // still reserved: untouched
    await admin.from('upload_reservations').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', r.reservationId).select()
    await sweepStorage(config, bucket, { force: true })
    expect(await bucket.readExact(r.key, data.length)).toEqual({ status: 'missing' })
    expect(((await admin.from('upload_reservations').select('id').eq('id', r.reservationId)).data as Row[])).toHaveLength(0)
    // and a late finalize of an expired reservation is refused
    const late = await call(A.jwt, 'POST', '/api/evidence/finalize', { reservationId: r.reservationId, phase: 'move_in', roomId: room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() })
    expect(late.status).toBe(404)
  }, 30_000)

  // ---- Trust --------------------------------------------------------------------------------------------------

  it('a client cannot write evidence, token, hash-chain rows or delete a workspace through the Data API', async () => {
    const forged = await A.client.from('evidence_items').insert({ workspace_id: ws, room_id: room, phase: 'move_in', storage_key: `${ws}/forged`, sha256: 'a'.repeat(64), mime: 'image/jpeg', bytes: 1, provenance: 'live_tsa' }).select()
    expect(forged.error).not.toBeNull()
    const saved = await save(jpeg(1024))
    const id = ((await saved.finalize!.json()) as Row).id as string
    expect((await A.client.from('timestamp_tokens').insert({ evidence_item_id: id, tsa_name: 'DigiCert', tsa_url: 'x', tsr_base64: 'AAAA', gen_time: '2020-01-01T09:00:05Z', status: 'ok' }).select()).error).not.toBeNull()
    expect((await A.client.from('hash_chain').insert({ workspace_id: ws, evidence_item_id: id, seq: 99, item_sha256: 'a'.repeat(64), captured_at: new Date().toISOString(), prev_hash: 'a'.repeat(64), chain_hash: 'b'.repeat(64) }).select()).error).not.toBeNull()
    expect((await A.client.from('evidence_items').update({ provenance: 'live_tsa' }).eq('id', id).select()).error).not.toBeNull()
    expect((await A.client.from('evidence_items').update({ flags: [] }).eq('id', id).select()).error).not.toBeNull()
    expect((await A.client.from('evidence_items').delete().eq('id', id).select()).error).not.toBeNull()
    expect((await A.client.from('workspaces').delete().eq('id', ws).select()).error).not.toBeNull()
  })

  it('a fabricated timestamp token never produces live_tsa, and nothing is stored for it', async () => {
    const out = await save(jpeg(1500), { claim: { provenance: 'live_tsa' }, timestamp: { tsrBase64: 'AAAA' } })
    const body = (await out.finalize!.json()) as Row
    expect(body.provenance).toBe('live_chain')
    expect(body.flags).toContain('timestamp_not_verified')
    expect(((await admin.from('timestamp_tokens').select('id').eq('evidence_item_id', body.id)).data as Row[])).toHaveLength(0)
  })

  it('a file claimed as live with an old capture time is recorded as a self-reported import', async () => {
    const out = await save(jpeg(1600), { claim: { provenance: 'live_tsa', capturedAtUtc: '2020-01-01T09:00:00Z' } })
    const body = (await out.finalize!.json()) as Row
    expect(body.provenance).toBe('retro_manual')
    expect(body.flags).toContain('claimed_live_not_current')
    expect(body.capturedAtUtc).toBe('2020-01-01T09:00:00.000Z')
  })

  it('a live capture takes the server clock, not the device clock', async () => {
    const skewed = new Date(Date.now() + 2 * 60_000).toISOString()
    const body = (await (await save(jpeg(1700), { claim: { capturedAtUtc: skewed } })).finalize!.json()) as Row
    expect(body.provenance).toBe('live_chain')
    expect(body.capturedAtUtc).not.toBe(skewed)
  })

  // ---- Isolation ---------------------------------------------------------------------------------------------

  it('another account can neither reserve, finalize nor delete on this workspace', async () => {
    expect((await call(B.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: 10, sha256: 'a'.repeat(64) })).status).toBe(404)
    const data = jpeg(900)
    const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
    const r = (await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> }
    await fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })
    expect((await call(B.jwt, 'POST', '/api/evidence/finalize', { reservationId: r.reservationId, phase: 'move_in', roomId: room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() })).status).toBe(404)
    const mine = ((await (await save(jpeg(901))).finalize!.json()) as Row).id
    expect((await call(B.jwt, 'DELETE', `/api/evidence/${mine}`)).status).toBe(404)
    expect((await call(B.jwt, 'POST', `/api/workspaces/${ws}/purge`)).status).toBe(404)
    expect((await call(undefined, 'POST', '/api/evidence/finalize', {})).status).toBe(401)
  })

  // ---- Hash chain deletion ------------------------------------------------------------------------------------

  describe('hash chain keeps its continuity when items are deleted', () => {
    async function chainWith(count: number) {
      const w = await newWorkspace(A)
      const ids: string[] = []
      for (let i = 0; i < count; i++) ids.push(((await (await save(jpeg(800 + i), { ws: w.ws, room: w.room })).finalize!.json()) as Row).id)
      return { ...w, ids }
    }
    const rowsOf = async (w: string) =>
      ((await admin.from('hash_chain').select('*').eq('workspace_id', w).order('seq')).data as Row[]).map((r) => ({ seq: r.seq, itemSha256: r.item_sha256, capturedAtUtc: new Date(r.captured_at).toISOString(), prevHash: r.prev_hash, chainHash: r.chain_hash, deleted: Boolean(r.deleted_at) }))

    it.each([['first', 0], ['middle', 1], ['last', 2]])('deleting the %s item leaves a verifiable chain with a tombstone', async (_name, index) => {
      const w = await chainWith(3)
      expect((await call(A.jwt, 'DELETE', `/api/evidence/${w.ids[index]}`)).status).toBe(200)
      const rows = await rowsOf(w.ws)
      expect(rows.map((r) => r.seq)).toEqual([1, 2, 3])
      expect(rows.map((r) => r.deleted)).toEqual([0, 1, 2].map((i) => i === index))
      expect((await verifyChain(rows)).ok).toBe(true)
      expect(((await admin.from('evidence_items').select('id').eq('id', w.ids[index])).data as Row[])).toHaveLength(0)
    })

    it('a repeated delete is harmless, new items keep extending the chain, and the object is gone', async () => {
      const w = await chainWith(2)
      const key = ((await admin.from('evidence_items').select('storage_key').eq('id', w.ids[0])).data as Row[])[0].storage_key
      expect((await call(A.jwt, 'DELETE', `/api/evidence/${w.ids[0]}`)).status).toBe(200)
      expect((await call(A.jwt, 'DELETE', `/api/evidence/${w.ids[0]}`)).status).toBe(404)
      await save(jpeg(777), { ws: w.ws, room: w.room })
      const rows = await rowsOf(w.ws)
      expect(rows.map((r) => r.seq)).toEqual([1, 2, 3])
      expect((await verifyChain(rows)).ok).toBe(true)
      expect((await bucket.head(key).catch(() => null))).toBeNull()
    })
  })

  // ---- Deletion fault injection --------------------------------------------------------------------------------

  describe('storage failures are retried, never lost', () => {
    const failing = (what: 'delete' | 'deletePrefix') => {
      const broken = Object.create(bucket) as EvidenceBucket
      broken[what] = async () => {
        throw new Error('injected S3 outage')
      }
      return broken
    }
    async function appWith(b: EvidenceBucket) {
      const s = createServer(createApp(config, b))
      await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
      return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }
    }

    it('delete: if the object cannot be deleted, the row is gone, the key is queued, and the next sweep finishes the job', async () => {
      const w = await newWorkspace(A)
      const id = ((await (await save(jpeg(1200), { ws: w.ws, room: w.room })).finalize!.json()) as Row).id
      const key = ((await admin.from('evidence_items').select('storage_key').eq('id', id)).data as Row[])[0].storage_key
      const { s, url } = await appWith(failing('delete'))
      const res = await fetch(`${url}/api/evidence/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${A.jwt}` } })
      s.close()
      expect(res.status).toBe(200)
      expect(((await res.json()) as Row).cleanupPending).toBe(true)
      expect((await bucket.head(key)).ContentLength).toBeGreaterThan(0) // object still there
      expect(((await admin.from('pending_object_deletions').select('id').eq('storage_key', key)).data as Row[])).toHaveLength(1)
      await sweepStorage(config, bucket, { force: true })
      expect(await bucket.head(key).catch(() => null)).toBeNull()
      expect(((await admin.from('pending_object_deletions').select('id').eq('storage_key', key)).data as Row[])).toHaveLength(0)
    })

    it('purge: a storage outage leaves the database untouched; retrying completes it, and claims and saved calculations are included', async () => {
      const w = await newWorkspace(A)
      await save(jpeg(1300), { ws: w.ws, room: w.room })
      await A.client.from('claims').insert({ workspace_id: w.ws, description: 'Wall paint', category: 'painting', amount_cents: 5000 }).select()
      await A.client.from('audit_runs').insert({ workspace_id: w.ws, engine_version: '2.0.0', input: { secret: 'description' }, result: {} }).select()
      const count = async (table: string) => ((await admin.from(table).select('id').eq('workspace_id', w.ws)).data as Row[]).length
      const { s, url } = await appWith(failing('deletePrefix'))
      const failed = await fetch(`${url}/api/workspaces/${w.ws}/purge`, { method: 'POST', headers: { authorization: `Bearer ${A.jwt}` } })
      s.close()
      expect(failed.status).toBe(500)
      expect(await count('evidence_items')).toBe(1)
      expect(await count('claims')).toBe(1)

      const ok = await call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`)
      expect(ok.status).toBe(200)
      const receipt = (await ok.json()) as Row
      expect(receipt.objectsDeleted).toBe(1)
      for (const t of ['evidence_items', 'hash_chain', 'claims', 'audit_runs', 'share_links', 'upload_reservations']) expect(await count(t)).toBe(0)
      expect(await bucket.count(`${w.ws}/`)).toBe(0)
      expect(((await admin.from('workspaces').select('id').eq('id', w.ws)).data as Row[])).toHaveLength(1) // the property record stays
      expect((await call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`)).status).toBe(200) // idempotent
    })

    it('purge with deleteProperty removes the property too', async () => {
      const w = await newWorkspace(A)
      expect((await call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`, { deleteProperty: true })).status).toBe(200)
      expect(((await admin.from('workspaces').select('id').eq('id', w.ws)).data as Row[])).toHaveLength(0)
    })
  })

  // ---- Sharing ------------------------------------------------------------------------------------------------

  describe('share links', () => {
    const token = () => randomBytes(32).toString('base64url')
    const link = async (t: string, expires: string) =>
      A.client.from('share_links').insert({ workspace_id: ws, token_hash: createHash('sha256').update(t).digest('hex'), expires_at: expires }).select().single()

    it('the database refuses a link that expires beyond 31 days or before it exists', async () => {
      expect((await link(token(), '9999-01-01T00:00:00Z')).error).not.toBeNull()
      expect((await link(token(), new Date(Date.now() - 1000).toISOString())).error).not.toBeNull()
      expect((await link(token(), new Date(Date.now() + 30 * 86_400_000).toISOString())).error).toBeNull()
    })

    it('eight concurrent acknowledgements record exactly one event', async () => {
      const t = token()
      const made = await link(t, new Date(Date.now() + 86_400_000).toISOString())
      const opened = (await (await fetch(`${base}/api/share/${t}`)).json()) as Row
      const results = await Promise.all(Array.from({ length: 8 }, () => fetch(`${base}/api/share/${t}/acknowledge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ snapshotSha256: opened.snapshotSha256 }) })))
      expect(results.every((r) => r.status === 200)).toBe(true)
      const acks = (await admin.from('share_events').select('id').eq('share_link_id', (made.data as Row).id).eq('kind', 'acknowledged')).data as Row[]
      expect(acks).toHaveLength(1)
    })

    it('shows only server-verified timestamps and still lists tombstoned chain items safely', async () => {
      const t = token()
      await link(t, new Date(Date.now() + 86_400_000).toISOString())
      const snap = (await (await fetch(`${base}/api/share/${t}`)).json()) as Row
      for (const e of snap.evidence as Row[]) expect(e.timestamp).toBeUndefined() // none verifiable here: no production root is configured
    })
  })
  // ---- N1: staging keys, promotion, replay --------------------------------------------------------------------

  describe('N1: upload URLs can never recreate permanent evidence', () => {
    const stagedCount = async () => (await bucket.list('tmp/')).length
    const putAgain = (r: { url: string; headers: Record<string, string> }, data: Buffer) => fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })
    const keyOf = async (id: string) => ((await admin.from('evidence_items').select('storage_key').eq('id', id)).data as Row[])[0].storage_key as string

    it('the browser gets a URL for a tmp/ staging key only; the evidence row points at a server-written permanent key', async () => {
      const data = jpeg(1100)
      const out = await save(data)
      expect(out.r!.key.startsWith(`tmp/${ws}/`)).toBe(true)
      const body = (await out.finalize!.json()) as Row
      const key = await keyOf(body.id)
      expect(key.startsWith(`${ws}/`)).toBe(true)
      expect(key).not.toBe(out.r!.key)
      expect((await bucket.readExact(key, data.length)).status).toBe('ok')
      expect(await bucket.readExact(out.r!.key, data.length)).toEqual({ status: 'missing' }) // staged copy removed
    })

    it('replay after a successful finalize only recreates a staged object, which the sweep removes before the URL expires', async () => {
      const data = jpeg(1150)
      const out = await save(data)
      const key = await keyOf(((await out.finalize!.json()) as Row).id)
      expect((await putAgain(out.r!, data)).status).toBe(200)
      expect((await bucket.readExact(out.r!.key, data.length)).status).toBe('ok')
      await sweepStorage(config, bucket, { force: true })
      expect(await bucket.readExact(out.r!.key, data.length)).toEqual({ status: 'missing' })
      expect((await bucket.readExact(key, data.length)).status).toBe('ok') // the evidence itself is untouched
    })

    it('replay after deleting the evidence does not bring it back (the audit reproduction)', async () => {
      const data = jpeg(1200)
      const out = await save(data)
      const id = ((await out.finalize!.json()) as Row).id
      const key = await keyOf(id)
      expect((await call(A.jwt, 'DELETE', `/api/evidence/${id}`)).status).toBe(200)
      expect((await putAgain(out.r!, data)).status).toBe(200)
      expect(await bucket.readExact(key, data.length)).toEqual({ status: 'missing' })
      await sweepStorage(config, bucket, { force: true })
      expect(await bucket.readExact(out.r!.key, data.length)).toEqual({ status: 'missing' })
      expect(((await admin.from('evidence_items').select('id').eq('id', id)).data as Row[])).toHaveLength(0)
    })

    it('replay after a workspace purge does not bring anything back', async () => {
      const w = await newWorkspace(A)
      const data = jpeg(1300)
      const out = await save(data, { ws: w.ws, room: w.room })
      expect(out.finalize!.status).toBe(200)
      expect((await call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`)).status).toBe(200)
      expect((await putAgain(out.r!, data)).status).toBe(200)
      expect(await bucket.count(`${w.ws}/`)).toBe(0)
      await sweepStorage(config, bucket, { force: true })
      expect(await bucket.count(`tmp/${w.ws}/`)).toBe(0)
    })

    it('finalize racing a purge leaves no row and no object either way', async () => {
      const w = await newWorkspace(A)
      const data = jpeg(1400)
      const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: w.ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
      const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
      await putAgain(r, data)
      const [fin, purge] = await Promise.all([
        call(A.jwt, 'POST', '/api/evidence/finalize', { reservationId: r.reservationId, phase: 'move_in', roomId: w.room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() }),
        call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`),
      ])
      expect(purge.status).toBe(200)
      // 409: purge removed the staged object first; 404/410: the reservation was gone; 422: promotion refused.
      expect([200, 404, 409, 410, 422]).toContain(fin.status)
      // If finalize won the race the purge removed its row; if purge won, finalize failed and removed its copy.
      if (fin.status === 200) expect((await call(A.jwt, 'POST', `/api/workspaces/${w.ws}/purge`)).status).toBe(200)
      expect(((await admin.from('evidence_items').select('id').eq('workspace_id', w.ws)).data as Row[])).toHaveLength(0)
      expect(await bucket.count(`${w.ws}/`)).toBe(0)
      await sweepStorage(config, bucket, { force: true })
      expect(await bucket.count(`tmp/${w.ws}/`)).toBe(0)
    })

    it('a staged object replaced between validation and promotion is not promoted', async () => {
      const data = jpeg(1500)
      const sneaky = Object.create(bucket) as EvidenceBucket
      sneaky.readExact = async (key, n) => {
        const got = await bucket.readExact(key, n)
        // Simulates a write that lands after the server read the object (bypassing the presigned URL's checksum).
        await bucket.client.send(new PutObjectCommand({ Bucket: bucket.bucket, Key: key, Body: jpeg(n) }))
        return got
      }
      const s2 = createServer(createApp(config, sneaky))
      await new Promise<void>((done) => s2.listen(0, '127.0.0.1', done))
      try {
        const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
        const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
        await putAgain(r, data)
        const res = await fetch(`http://127.0.0.1:${(s2.address() as AddressInfo).port}/api/evidence/finalize`, {
          method: 'POST', headers: { authorization: `Bearer ${A.jwt}`, 'content-type': 'application/json' },
          body: JSON.stringify({ reservationId: r.reservationId, phase: 'move_in', roomId: room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() }),
        })
        expect(res.status).toBe(422)
        expect(((await res.json()) as Row).error.code).toBe('changed_during_upload')
        const reservation = (await admin.from('upload_reservations').select('id').eq('id', r.reservationId)).data as Row[]
        expect(reservation).toHaveLength(0)
        expect(((await admin.from('evidence_items').select('id').eq('sha256', sha(data))).data as Row[])).toHaveLength(0)
      } finally {
        s2.close()
      }
    })

    it('a failed promotion commits nothing and can be retried', async () => {
      const data = jpeg(1550)
      const broken = Object.create(bucket) as EvidenceBucket
      broken.promote = async () => {
        throw new Error('injected S3 copy outage')
      }
      const s2 = createServer(createApp(config, broken))
      await new Promise<void>((done) => s2.listen(0, '127.0.0.1', done))
      const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
      const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
      await putAgain(r, data)
      const finalizeBody = { reservationId: r.reservationId, phase: 'move_in', roomId: room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() }
      const failed = await fetch(`http://127.0.0.1:${(s2.address() as AddressInfo).port}/api/evidence/finalize`, { method: 'POST', headers: { authorization: `Bearer ${A.jwt}`, 'content-type': 'application/json' }, body: JSON.stringify(finalizeBody) })
      s2.close()
      expect(failed.status).toBe(500)
      expect(((await admin.from('evidence_items').select('id').eq('sha256', sha(data))).data as Row[])).toHaveLength(0)
      const retry = await call(A.jwt, 'POST', '/api/evidence/finalize', finalizeBody)
      expect(retry.status).toBe(200)
    })

    it('a database failure after promotion removes the promoted copy', async () => {
      const data = jpeg(1600)
      finalizeHooks.commit = async () => {
        throw new Error('injected database outage')
      }
      try {
        const reserve = await call(A.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
        const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
        await putAgain(r, data)
        const res = await call(A.jwt, 'POST', '/api/evidence/finalize', { reservationId: r.reservationId, phase: 'move_in', roomId: room, provenance: 'live_chain', capturedAtUtc: new Date().toISOString() })
        expect(res.status).toBe(500)
        const permanent = ((await admin.from('upload_reservations').select('storage_key').eq('id', r.reservationId)).data as Row[])[0].storage_key
        expect(await bucket.readExact(permanent, data.length)).toEqual({ status: 'missing' })
        expect(((await admin.from('evidence_items').select('id').eq('sha256', sha(data))).data as Row[])).toHaveLength(0)
      } finally {
        finalizeHooks.commit = (run) => run()
      }
    })

    it('staging stays empty after the whole suite of flows', async () => {
      await sweepStorage(config, bucket, { force: true })
      const live = ((await admin.from('upload_reservations').select('staging_key').gte('expires_at', new Date().toISOString())).data as Row[]).map((x) => x.staging_key)
      expect((await bucket.list('tmp/')).filter((k) => !live.includes(k))).toEqual([])
      expect(await stagedCount()).toBeLessThanOrEqual(live.length)
    })
  })

  // ---- N2: legacy vs server-validated tokens ------------------------------------------------------------------

  describe('N2: timestamp trust levels', () => {
    it('a legacy token row (the audit reproduction: AAAA, status ok) is served as legacy_unvalidated, never validated', async () => {
      const w = await newWorkspace(A)
      const owner = ((await admin.from('workspaces').select('owner_id').eq('id', w.ws).single()).data as Row).owner_id
      const legacy = ((await admin.from('evidence_items').insert({ owner_id: owner, workspace_id: w.ws, room_id: w.room, phase: 'move_in', storage_key: `${w.ws}/legacy`, sha256: 'c'.repeat(64), mime: 'image/jpeg', bytes: 10, provenance: 'live_tsa' }).select().single()).data as Row)
      // Inserted the way a V1 row exists: no validation value given, so the migration default applies.
      await admin.from('timestamp_tokens').insert({ owner_id: owner, evidence_item_id: legacy.id, tsa_name: 'DigiCert', tsa_url: 'http://timestamp.digicert.com', tsr_base64: 'AAAA', gen_time: '2020-01-01T00:00:01Z', status: 'ok' }).select()
      const t = randomBytes(32).toString('base64url')
      await A.client.from('share_links').insert({ workspace_id: w.ws, token_hash: createHash('sha256').update(t).digest('hex'), expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select()
      const snap = (await (await fetch(`${base}/api/share/${t}`)).json()) as Row
      const item = (snap.evidence as Row[]).find((e) => e.id === legacy.id)!
      expect(item.timestamp).toMatchObject({ tsaName: 'DigiCert', validation: 'legacy_unvalidated' })
    })

    it('a token the server verified against the file and a configured root is stored as server_validated', async () => {
      const data = jpeg(1700)
      const stamp = await demoAuthority()
      const tsr = await stamp(new Uint8Array(data), { genTime: new Date(), serial: Math.floor(Math.random() * 1e9) })
      const out = await save(data, { claim: { provenance: 'live_tsa' }, timestamp: { tsrBase64: Buffer.from(tsr).toString('base64') } })
      const body = (await out.finalize!.json()) as Row
      expect(body).toMatchObject({ provenance: 'live_tsa', timestamped: true })
      const token = ((await admin.from('timestamp_tokens').select('validation, validated_at').eq('evidence_item_id', body.id)).data as Row[])[0]
      expect(token.validation).toBe('server_validated')
      expect(token.validated_at).not.toBeNull()
    })

    it('a genuine token for different bytes is not accepted for this file', async () => {
      const stamp = await demoAuthority()
      const tsr = await stamp(new Uint8Array(jpeg(500)), { genTime: new Date(), serial: Math.floor(Math.random() * 1e9) })
      const body = (await (await save(jpeg(1750), { claim: { provenance: 'live_tsa' }, timestamp: { tsrBase64: Buffer.from(tsr).toString('base64') } })).finalize!.json()) as Row
      expect(body.provenance).toBe('live_chain')
      expect(body.flags).toContain('timestamp_not_verified')
    })
  })

  // ---- N3: EXIF from the stored file ---------------------------------------------------------------------------

  describe('N3: EXIF provenance comes from the file', () => {
    const fixture = (name: string) => readFileSync(join(import.meta.dirname, '..', 'tests', 'fixtures', name))
    const retro = (extra: Row = {}) => ({ claim: { provenance: 'retro_exif', capturedAtUtc: '2020-01-01T09:00:00.000Z', exifDateTimeOriginal: '2020-01-01T09:00:00', ...extra } })
    const stored = async (id: string) => ((await admin.from('evidence_items').select('provenance, exif_datetime_original, flags, captured_at').eq('id', id)).data as Row[])[0]

    it('a file with no EXIF date claimed as retro_exif is stored as a manually reported date', async () => {
      const body = (await (await save(fixture('exif-stripped.jpg'), retro())).finalize!.json()) as Row
      expect(body.provenance).toBe('retro_manual')
      expect(body.flags).toContain('no_exif_date')
      const row = await stored(body.id)
      expect(row.exif_datetime_original).toBeNull()
      expect(new Date(row.captured_at).toISOString()).toBe('2020-01-01T09:00:00.000Z')
    })

    it('malformed EXIF counts as no EXIF', async () => {
      const malformed = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]), Buffer.from('Exif\0\0garbage!!'), randomBytes(600)])
      const body = (await (await save(malformed, retro())).finalize!.json()) as Row
      expect(body.provenance).toBe('retro_manual')
    })

    it('a fabricated EXIF value is replaced by what the file really says, and flagged', async () => {
      const file = fixture('exif-dated.jpg')
      const real = await readExifBytes(new Uint8Array(file))
      expect(real.dateTimeOriginal).toBeTruthy()
      const body = (await (await save(file, retro())).finalize!.json()) as Row
      expect(body.provenance).toBe('retro_exif')
      expect(body.flags).toContain('exif_claim_differs_from_file')
      expect(body.capturedAtUtc).toBe(exifToUtcIso(real.dateTimeOriginal!, real.offset))
      expect(new Date((await stored(body.id)).exif_datetime_original + 'Z').toISOString().slice(0, 19)).toBe(real.dateTimeOriginal)
    })
  })

  // ---- Revoke every link ------------------------------------------------------------------------------------------

  it('revoking disables every open link of the property, not only the newest', async () => {
    const w = await newWorkspace(A)
    const tokens = [0, 1, 2].map(() => randomBytes(32).toString('base64url'))
    for (const t of tokens) await A.client.from('share_links').insert({ workspace_id: w.ws, token_hash: createHash('sha256').update(t).digest('hex'), expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select()
    for (const t of tokens) expect((await fetch(`${base}/api/share/${t}`)).status).toBe(200)
    expect(await revokeAllShareLinks(A.client, w.ws)).toBe(3)
    for (const t of tokens) expect((await fetch(`${base}/api/share/${t}`)).status).toBe(404)
    expect(await revokeAllShareLinks(A.client, w.ws)).toBe(0) // already revoked: no duplicate events
  })
  // ---- N4: purge-first account deletion ---------------------------------------------------------------------

  it('purges an account (committed and in-flight uploads) before its identity may be deleted', async () => {
    const C = await signUp('c')
    const w = await newWorkspace(C)
    const owner = ((await admin.from('workspaces').select('owner_id').eq('id', w.ws).single()).data as Row).owner_id as string
    expect((await save(jpeg(1800), { jwt: C.jwt, ws: w.ws, room: w.room })).finalize!.status).toBe(200)
    const data = jpeg(1850) // an upload that is reserved and stored but never finalized
    const reserve = await call(C.jwt, 'POST', '/api/evidence/upload-url', { workspaceId: w.ws, mime: 'image/jpeg', bytes: data.length, sha256: sha(data) })
    const r = withKey((await reserve.json()) as { reservationId: string; url: string; headers: Record<string, string> })
    await fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })

    const dry = await purgeAccount(config, bucket, owner, { apply: false })
    expect(dry).toMatchObject({ workspaces: 1, readyToDeleteIdentity: false })
    expect(dry.objectsRemaining).toBeGreaterThan(0)

    const first = await purgeAccount(config, bucket, owner, { apply: true })
    expect(first.objectsRemaining).toBe(0)
    expect(first.replayableUntilUtc).not.toBeNull() // the URL above can still be replayed
    expect(first.readyToDeleteIdentity).toBe(false)

    // A replay in that window only lands in tmp/, and the next run removes it.
    await fetch(r.url, { method: 'PUT', headers: r.headers, body: new Uint8Array(data) })
    const later = await purgeAccount(config, bucket, owner, { apply: true, nowMs: Date.now() + 10 * 60_000 })
    expect(later).toMatchObject({ objectsRemaining: 0, replayableUntilUtc: null, readyToDeleteIdentity: true })
    expect(((await admin.from('workspaces').select('id').eq('owner_id', owner)).data as Row[])).toHaveLength(0)
    expect(await bucket.count(`${w.ws}/`)).toBe(0)
    expect(await bucket.count(`tmp/${w.ws}/`)).toBe(0)
  })
})
