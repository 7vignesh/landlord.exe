// Migration rehearsal on POPULATED V1 data. LOCAL STACK ONLY: it runs `local reset --yes`, which drops all local data.
//
//   npx tsx scripts/rehearse-migrations.ts
//
// 1. Applies migrations 1-3 only (production's state), 2. seeds V1-shaped data: evidence with stored objects, a legacy
// "AAAA" token row, a 3-row hash chain, a share link with TWO acknowledgements (the case that broke migration 5), and a
// 365-day link, 3. applies migration 4, then 5, checking after each, 4. exercises the new server against the old rows.
// Prints PASS/FAIL lines and deletes its test users.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, renameSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createApp } from '../server/app'
import { adminBackend } from '../server/backend'
import { loadConfig } from '../server/config'
import { EvidenceBucket } from '../server/s3'
import { nextChainRow, verifyChain } from '../src/lib/hash'

const aws = process.platform === 'win32' ? 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe' : 'aws'
const cli = (...args: string[]) => execFileSync(aws, ['amplifygen3', 'local', ...args], { encoding: 'utf8' })
const sql = (q: string) => JSON.parse(cli('db', 'query', q)) as Record<string, unknown>[]
const root = join(import.meta.dirname, '..')
const dir = join(root, 'migrations')
// Same drive as migrations/ (rename across drives fails); git-ignored.
const hold = join(root, '.smoke', `mig-hold-${Date.now()}`)
mkdirSync(hold, { recursive: true })
const later = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().slice(3)
const results: boolean[] = []
const check = (name: string, ok: boolean, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`)
}
const restore = (f: string) => renameSync(join(hold, f), join(dir, f))

process.env.AMPLIFY_BACKEND_URL ??= 'http://localhost:3001'
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ??= 'hpk_v1.local'
const config = loadConfig()
const bucket = new EvidenceBucket(config)
const emails: string[] = []
const seededWorkspaces: string[] = []

try {
  for (const f of later) renameSync(join(dir, f), join(hold, f))
  console.log(`holding back: ${later.join(', ')}`)
  cli('reset', '--yes')
  check('V1 schema (migrations 1-3) applied', sql("select count(*) n from information_schema.columns where table_name = 'evidence_items' and column_name = 'kind'")[0].n === '0')

  // ---- Seed V1 data ------------------------------------------------------------------------------------
  const password = `Pw-${randomUUID()}`
  const user = async (tag: string) => {
    const c = createClient(config.backendUrl, config.publishableKey)
    const email = `rehearse-${tag}-${Date.now()}@example.com`
    emails.push(email)
    for (const r of [await c.auth.signUp.email({ email, password, name: tag }), await c.auth.signIn.email({ email, password })]) if (r.error) throw new Error(r.error.message)
    return { c, jwt: (await c.auth.getSession()).data!.session!.access_token as string }
  }
  const A = await user('a')
  const admin = adminBackend(config)
  await bucket.ensureLocalBucket()
  const ws = (await A.c.from('workspaces').insert({ name: 'V1 flat', lease_start: '2023-09-01', lease_end: '2025-09-01', deposit_cents: 240000 }).select().single()).data!
  seededWorkspaces.push(ws.id)
  const room = (await A.c.from('rooms').insert({ workspace_id: ws.id, name: 'Kitchen' }).select().single()).data!
  // V1 clients inserted evidence, tokens and chain rows themselves.
  let tip: { seq: number; chainHash: string } | undefined
  const ids: string[] = []
  for (let i = 0; i < 3; i++) {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(500 + i)])
    const sha = createHash('sha256').update(bytes).digest('hex')
    const key = `${ws.id}/${randomUUID()}`
    await bucket.client.send(new (await import('@aws-sdk/client-s3')).PutObjectCommand({ Bucket: bucket.bucket, Key: key, Body: bytes, ServerSideEncryption: 'AES256' }))
    const at = new Date(Date.now() - (3 - i) * 60_000).toISOString()
    const e = (await A.c.from('evidence_items').insert({ workspace_id: ws.id, room_id: room.id, phase: 'move_in', storage_key: key, sha256: sha, mime: 'image/jpeg', bytes: bytes.length, captured_at: at, provenance: i === 0 ? 'live_tsa' : 'live_chain' }).select().single())
    if (e.error) throw new Error(`V1 evidence insert: ${e.error.message}`)
    ids.push(e.data!.id)
    if (i === 0) {
      const t = await A.c.from('timestamp_tokens').insert({ evidence_item_id: e.data!.id, tsa_name: 'DigiCert', tsa_url: 'http://timestamp.digicert.com', tsr_base64: 'AAAA', gen_time: '2020-01-01T00:00:01Z', status: 'ok' }).select()
      if (t.error) throw new Error(`V1 token insert: ${t.error.message}`)
    } else {
      const row = await nextChainRow(tip, sha, at)
      tip = row
      const c = await A.c.from('hash_chain').insert({ workspace_id: ws.id, evidence_item_id: e.data!.id, seq: row.seq, item_sha256: sha, captured_at: at, prev_hash: row.prevHash, chain_hash: row.chainHash }).select()
      if (c.error) throw new Error(`V1 chain insert: ${c.error.message}`)
    }
  }
  const token = randomBytes(32).toString('base64url')
  const longToken = randomBytes(32).toString('base64url')
  const hash = (t: string) => createHash('sha256').update(t).digest('hex')
  const link = (await A.c.from('share_links').insert({ workspace_id: ws.id, token_hash: hash(token), expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString() }).select().single()).data!
  const longLink = (await A.c.from('share_links').insert({ workspace_id: ws.id, token_hash: hash(longToken), expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() }).select().single()).data!
  // V1 had no uniqueness: two acknowledgements on one link, written by the service role as the old share route did.
  for (const at of ['2026-11-01T10:00:00Z', '2026-11-01T10:00:00Z', '2026-11-02T09:00:00Z']) {
    await admin.from('share_events').insert({ share_link_id: link.id, owner_id: ws.owner_id, kind: 'acknowledged', at_utc: at }).select()
  }
  await admin.from('share_events').insert({ share_link_id: longLink.id, owner_id: ws.owner_id, kind: 'acknowledged', at_utc: '2026-11-03T09:00:00Z' }).select()
  const acksBefore = sql(`select id from public.share_events where share_link_id = '${link.id}' and kind = 'acknowledged' order by at_utc, id`).map((r) => r.id)
  check('seeded duplicate acknowledgements (3 on one link)', acksBefore.length === 3)

  // ---- Migration 4 --------------------------------------------------------------------------------------
  restore(later[0])
  cli('migration', 'apply')
  check('migration 4 applied over V1 data', sql("select count(*) n from public.evidence_items where kind = 'photo'")[0].n === '3')

  // ---- Migration 5 --------------------------------------------------------------------------------------
  const pre = sql(`select share_link_id, count(*) n from public.share_events where kind = 'acknowledged' group by 1 having count(*) > 1`)
  check('preflight query finds the duplicate', pre.length === 1)
  for (const f of later.slice(1)) restore(f)
  try {
    cli('migration', 'apply')
  } catch (e) {
    const left = sql("select to_regclass('public.upload_reservations') r, has_table_privilege('authenticated','public.evidence_items','insert') i")[0]
    check('a failed migration 5 left nothing half-applied', left.r === null && String(left.i) !== 'false' && String(left.i) !== 'f', JSON.stringify(left))
    throw new Error(`migration 5 failed: ${String((e as { stdout?: string }).stdout ?? e).slice(0, 300)}`)
  }
  const kept = sql(`select id from public.share_events where share_link_id = '${link.id}' and kind = 'acknowledged'`).map((r) => r.id)
  const archived = sql(`select id from public.share_events_duplicate_acks where share_link_id = '${link.id}' order by at_utc, id`).map((r) => r.id)
  check('migration 5 applied; earliest acknowledgement kept', kept.length === 1 && kept[0] === acksBefore[0], JSON.stringify({ kept, first: acksBefore[0] }))
  check('later duplicates archived, not deleted', archived.length === 2 && archived.every((id) => acksBefore.includes(id)))
  check('other link acknowledgements untouched', sql(`select count(*) n from public.share_events where share_link_id = '${longLink.id}' and kind = 'acknowledged'`)[0].n === '1')
  check('V1 rows survived (3 evidence, 1 token, 2 chain rows, 2 links)', sql(`select (select count(*) from public.evidence_items) e, (select count(*) from public.timestamp_tokens) t, (select count(*) from public.hash_chain) c, (select count(*) from public.share_links) l`).every((r) => r.e === '3' && r.t === '1' && r.c === '2' && r.l === '2'))
  check('legacy token marked legacy_unvalidated', sql("select validation from public.timestamp_tokens")[0].validation === 'legacy_unvalidated')
  check('client evidence insert and workspace delete revoked', sql("select has_table_privilege('authenticated','public.evidence_items','insert') i, has_table_privilege('authenticated','public.workspaces','delete') d").every((r) => r.i === false || r.i === 'f') )
  check('server functions installed', sql("select count(*) n from pg_proc where proname in ('reserve_upload','finalize_evidence','delete_evidence','purge_workspace')")[0].n === '4')

  // ---- The new server against the old rows ----------------------------------------------------------------
  const server = createServer(createApp(config, bucket))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    const snap = (await (await fetch(`${base}/api/share/${token}`)).json()) as { evidence: { id: string; timestamp?: { validation: string } }[] }
    check('share view shows the V1 token as not validated', snap.evidence.find((e) => e.id === ids[0])?.timestamp?.validation === 'legacy_unvalidated', JSON.stringify(snap).slice(0, 200))
    check('365-day V1 link still opens (constraint is NOT VALID)', (await fetch(`${base}/api/share/${longToken}`)).status === 200)
    const del = await fetch(`${base}/api/evidence/${ids[1]}`, { method: 'DELETE', headers: { authorization: `Bearer ${A.jwt}` } })
    const rows = sql(`select seq, item_sha256, captured_at, prev_hash, chain_hash, deleted_at from public.hash_chain where workspace_id = '${ws.id}' order by seq`)
    const chain = rows.map((r) => ({ seq: Number(r.seq), itemSha256: String(r.item_sha256), capturedAtUtc: new Date(String(r.captured_at)).toISOString(), prevHash: String(r.prev_hash), chainHash: String(r.chain_hash) }))
    check('deleting a V1 chained item leaves a tombstone and a valid chain', del.status === 200 && rows.length === 2 && rows[0].deleted_at !== null && (await verifyChain(chain)).ok)
    const purge = await fetch(`${base}/api/workspaces/${ws.id}/purge`, { method: 'POST', headers: { authorization: `Bearer ${A.jwt}` } })
    check('purge of a V1 workspace removes every object', purge.status === 200 && (await bucket.count(`${ws.id}/`)) === 0)
  } finally {
    server.close()
  }
} finally {
  for (const f of readdirSync(hold)) restore(f)
  // Objects first: a failed rehearsal must not leave seeded objects behind (user deletion never touches storage).
  for (const id of seededWorkspaces) await bucket.deletePrefix(`${id}/`).catch(() => undefined)
  for (const email of emails) {
    try {
      cli('backend', 'user', 'delete', '--email', email, '--yes')
    } catch {
      console.warn('could not delete test user', email)
    }
  }
}
const ok = results.length > 0 && results.every(Boolean)
console.log(ok ? '\nREHEARSAL OK' : '\nREHEARSAL FAILED')
process.exitCode = ok ? 0 : 1
