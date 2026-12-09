import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError, adminBackend, must, userBackend } from '../backend'
import type { ServerConfig } from '../config'
import { SHA256_HEX, UUID, bearer, readBody, readJson, sendJson } from '../http'
import type { EvidenceBucket } from '../s3'
import { decideProvenance } from '../trust'
import { PROVENANCE_VALUES, type Provenance } from '../../src/lib/provenance'
import { nextChainRow } from '../../src/lib/hash'
import { sniffMime } from '../../src/lib/evidenceKinds'
import { verifyTimestampToken } from '../../src/lib/verify/tsr'
import { PRODUCTION_ANCHORS } from '../../src/lib/trustAnchors'
import { base64ToBytes } from '../../src/lib/bytes'

const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
const DOCUMENT_MIME = new Set([...PHOTO_MIME, 'application/pdf'])
const KINDS = new Set(['photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document'])
export const MAX_BYTES = 15 * 1024 * 1024
/**
 * Per-workspace limits, so one account cannot run the free-tier bucket out. The byte limit is below the verifier's
 * 260 MB archive limit, so a workspace that fills its quota can still export a bundle that verifies.
 */
export const QUOTA = { items: 100, bytes: 240 * 1024 * 1024 }
/** How long a reservation holds quota. The presigned URL itself lives 5 minutes. */
export const RESERVATION_TTL_SECONDS = 15 * 60

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

/** Proves the caller can see the workspace, by asking the database as the caller (RLS decides). */
async function assertWorkspaceAccess(config: ServerConfig, jwt: string, workspaceId: string) {
  if (!UUID.test(workspaceId)) throw new HttpError(400, 'bad_request', 'Invalid property id.')
  const db = userBackend(config, jwt)
  const rows = must<Row[]>(await db.from('workspaces').select('id, name, owner_id').eq('id', workspaceId).limit(1), 'check the property')
  if (rows.length === 0) throw new HttpError(404, 'not_found', 'Property not found.')
  return { db, workspace: rows[0], owner: rows[0].owner_id as string }
}

type RpcResult<T> = { data: T | null; error: { message: string; code?: string } | null }

/** Maps a failed database function call to an HTTP error without leaking internals. */
function rpcOrThrow<T>(res: RpcResult<T>, what: string): T {
  if (!res.error) return res.data as T
  const text = `${res.error.message ?? ''}`
  if (text.includes('quota_exceeded')) {
    throw new HttpError(413, 'quota_exceeded', `This property has reached its limit of ${QUOTA.items} files or ${QUOTA.bytes / 1024 / 1024} MB. Remove something you no longer need first.`)
  }
  if (text.includes('reservation_expired')) throw new HttpError(410, 'reservation_expired', 'The upload took too long. Try again.')
  if (text.includes('reservation_not_found')) throw new HttpError(404, 'not_found', 'Upload not found. Try again.')
  if (text.includes('workspace_not_found')) throw new HttpError(404, 'not_found', 'Property not found.')
  if (text.includes('chain_conflict')) throw new HttpError(409, 'chain_conflict', 'Another photo was saved at the same moment. Try again.')
  if (res.error.code === '23503' || res.error.code === '23514' || res.error.code === '22P02') throw new HttpError(400, 'bad_request', 'Some of the details are not valid.')
  console.error(`[backend] ${what}:`, res.error.code, res.error.message)
  throw new HttpError(502, 'backend_error', `Could not ${what}.`)
}

/** POST /api/evidence/upload-url  { workspaceId, mime, bytes, sha256, kind }  ->  reserves quota and returns a presigned PUT. */
export async function uploadUrlRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket) {
  const jwt = bearer(req)
  const body = await readJson<{ workspaceId: string; mime: string; bytes: number; sha256: string; kind?: string }>(req)
  const kind = body.kind ?? 'photo'
  if (!KINDS.has(kind)) throw new HttpError(400, 'bad_request', 'Unknown kind of evidence.')
  if (!(kind === 'photo' ? PHOTO_MIME : DOCUMENT_MIME).has(body.mime)) {
    throw new HttpError(400, 'bad_request', kind === 'photo' ? 'Use a JPEG, PNG, WebP or HEIC photo.' : 'Use a PDF, or a JPEG, PNG, WebP or HEIC image of the document.')
  }
  if (!Number.isSafeInteger(body.bytes) || body.bytes < 1 || body.bytes > MAX_BYTES) throw new HttpError(400, 'bad_request', 'Files must be under 15 MB.')
  if (typeof body.sha256 !== 'string' || !SHA256_HEX.test(body.sha256)) throw new HttpError(400, 'bad_request', 'Invalid SHA-256.')
  const { owner } = await assertWorkspaceAccess(config, jwt, body.workspaceId)
  await sweepStorage(config, bucket).catch((e) => console.error('[sweep]', e instanceof Error ? e.message : e))

  const key = `${body.workspaceId}/${randomUUID()}`
  const reservationId = rpcOrThrow<string>(
    await adminBackend(config).rpc('reserve_upload', {
      p_owner: owner, p_workspace: body.workspaceId, p_key: key, p_kind: kind, p_mime: body.mime, p_bytes: body.bytes, p_sha256: body.sha256,
      p_ttl_seconds: RESERVATION_TTL_SECONDS, p_max_items: QUOTA.items, p_max_bytes: QUOTA.bytes,
    }),
    'reserve the upload',
  )
  const { url, headers } = await bucket.presignUpload(key, body.mime, body.sha256, body.bytes)
  sendJson(res, 200, { reservationId, key, url, headers, expiresIn: config.urlTtlSeconds })
}

interface FinalizeBody {
  reservationId: string
  phase: string
  roomId?: string
  baselineItemId?: string
  provenance: string
  capturedAtUtc: string
  exifDateTimeOriginal?: string
  exifOffset?: string
  flags?: string[]
  tags?: string[]
  note?: string
  inPacket?: boolean
  timestamp?: { tsrBase64: string; tsaName?: string; tsaUrl?: string }
}

const strings = (v: unknown, what: string, maxItems: number, maxLen: number): string[] => {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > maxItems || v.some((s) => typeof s !== 'string' || s.length > maxLen)) throw new HttpError(400, 'bad_request', `${what} are not valid.`)
  return v as string[]
}

/**
 * POST /api/evidence/finalize  ->  the only way an evidence row is created.
 *
 * The server reads the uploaded object itself and checks its size, SHA-256 and real file type against the
 * reservation. It then decides provenance and capture time (trust.ts), verifies any timestamp token against the
 * configured production roots and the file's own bytes, and extends the hash chain from the stored tip. Row, token,
 * chain row and reservation change in one database transaction.
 */
export async function finalizeRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket) {
  const jwt = bearer(req)
  const body = await readJson<FinalizeBody>(req, 256 * 1024)
  if (!UUID.test(String(body.reservationId))) throw new HttpError(400, 'bad_request', 'Invalid upload id.')
  if (!(PROVENANCE_VALUES as readonly string[]).includes(body.provenance)) throw new HttpError(400, 'bad_request', 'Unknown provenance.')
  if (typeof body.capturedAtUtc !== 'string' || !Number.isFinite(Date.parse(body.capturedAtUtc))) throw new HttpError(400, 'bad_request', 'Invalid capture date.')
  if (!['move_in', 'move_out', 'other'].includes(body.phase)) throw new HttpError(400, 'bad_request', 'Invalid phase.')
  if (body.roomId && !UUID.test(body.roomId)) throw new HttpError(400, 'bad_request', 'Invalid room.')
  if (body.baselineItemId && !UUID.test(body.baselineItemId)) throw new HttpError(400, 'bad_request', 'Invalid baseline.')
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 2000)) throw new HttpError(400, 'bad_request', 'The note is too long.')
  const tags = strings(body.tags, 'Tags', 30, 100)
  const clientFlags = strings(body.flags, 'Flags', 20, 60)
  if (body.timestamp !== undefined && (typeof body.timestamp.tsrBase64 !== 'string' || body.timestamp.tsrBase64.length > 90_000)) throw new HttpError(400, 'bad_request', 'The timestamp is not valid.')

  const admin = adminBackend(config)
  const reservations = must<Row[]>(await admin.from('upload_reservations').select('*').eq('id', body.reservationId).limit(1), 'find the upload')
  const r = reservations[0]
  if (!r) throw new HttpError(404, 'not_found', 'Upload not found. Try again.')
  // The caller must be able to see the reservation's workspace (RLS), and that workspace's owner is the row owner.
  const { owner } = await assertWorkspaceAccess(config, jwt, r.workspace_id)
  if (owner !== r.owner_id) throw new HttpError(404, 'not_found', 'Upload not found. Try again.')
  if (Date.parse(r.expires_at) <= Date.now()) throw new HttpError(410, 'reservation_expired', 'The upload took too long. Try again.')
  if (r.kind === 'photo' ? !body.roomId || body.phase === 'other' : body.phase !== 'other' || body.roomId) throw new HttpError(400, 'bad_request', 'The details do not fit this kind of file.')

  // 1. The object itself --------------------------------------------------------------------------------
  const reject = async (code: string, message: string): Promise<never> => {
    await bucket.delete(r.storage_key).catch(() => undefined)
    must(await admin.from('upload_reservations').delete().eq('id', r.id).select('id'), 'clear the upload')
    throw new HttpError(422, code, message)
  }
  const object = await bucket.readExact(r.storage_key, Number(r.bytes))
  if (object.status === 'missing') throw new HttpError(409, 'not_uploaded', 'The file has not reached storage yet.')
  if (object.status === 'size') return reject('size_mismatch', 'The stored file is not the size that was declared, so it was rejected.')
  const bytes = object.bytes
  if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) return reject('hash_mismatch', 'The stored file does not match its SHA-256, so it was rejected.')
  const type = sniffMime(bytes)
  if (type !== r.mime || (r.kind === 'photo' && type === 'application/pdf')) return reject('type_mismatch', 'The file contents are not the type that was declared, so it was rejected.')

  // 2. The timestamp token, if one was presented: verified here against roots configured on the server ------------
  const nowUtc = new Date().toISOString()
  let tokenFacts: { verified: boolean; genTimeUtc?: string; authority?: string } = { verified: false }
  if (body.timestamp) {
    try {
      const v = await verifyTimestampToken(base64ToBytes(body.timestamp.tsrBase64), bytes, config.trustAnchors ?? PRODUCTION_ANCHORS, { referenceTimeUtc: nowUtc })
      tokenFacts = v.status === 'pass' && v.anchorKind === 'production' ? { verified: true, genTimeUtc: v.genTimeUtc, authority: v.anchor } : { verified: false }
    } catch {
      tokenFacts = { verified: false }
    }
  }
  const decision = decideProvenance({ claimed: body.provenance as Provenance, claimedCapturedAtUtc: body.capturedAtUtc, nowUtc, tokenPresented: Boolean(body.timestamp), token: tokenFacts })
  if (decision.provenance === 'retro_exif' && !body.exifDateTimeOriginal) throw new HttpError(400, 'bad_request', 'An EXIF date is required for this provenance.')
  // Flags the client may add are descriptive; the server's own flags are always appended.
  const flags = [...new Set([...clientFlags.filter((f) => !f.startsWith('claimed_') && f !== 'timestamp_not_verified'), ...decision.flags])]
  const item = {
    in_packet: body.inPacket ?? r.kind === 'photo', room_id: body.roomId ?? '', phase: body.phase, baseline_item_id: body.baselineItemId ?? '',
    captured_at: decision.capturedAtUtc, provenance: decision.provenance,
    exif_datetime_original: decision.provenance === 'retro_exif' ? (body.exifDateTimeOriginal ?? '') : '', exif_offset: decision.provenance === 'retro_exif' ? (body.exifOffset ?? '') : '',
    flags, tags, note: body.note ?? '',
  }
  const token =
    decision.token === 'none' || !body.timestamp
      ? null
      : { tsa_name: tokenFacts.authority, tsa_url: config.tsaUpstreams[0]?.url ?? 'not recorded', tsr_base64: body.timestamp.tsrBase64, gen_time: tokenFacts.genTimeUtc, stamped_for: decision.token }

  // 3. Hash chain (fallback evidence only), extended from the stored tip; retried if another photo won the race --------
  let id: string | undefined
  for (let attempt = 0; attempt < 3 && !id; attempt++) {
    let chain: Row | null = null
    if (decision.provenance === 'live_chain') {
      const tip = must<Row[]>(await admin.from('hash_chain').select('seq, chain_hash').eq('workspace_id', r.workspace_id).order('seq', { ascending: false }).limit(1), 'read the hash chain')[0]
      const row = await nextChainRow(tip ? { seq: tip.seq, chainHash: tip.chain_hash } : undefined, r.sha256, decision.capturedAtUtc)
      chain = { seq: row.seq, prev_hash: row.prevHash, chain_hash: row.chainHash }
    }
    const out = await admin.rpc('finalize_evidence', { p_owner: owner, p_reservation: r.id, p_item: item, p_token: token, p_chain: chain })
    if (out.error && `${out.error.message}`.includes('chain_conflict') && attempt < 2) continue
    id = rpcOrThrow<string>(out, 'save the evidence')
  }
  sendJson(res, 200, { id: id!, provenance: decision.provenance, capturedAtUtc: decision.capturedAtUtc, flags, timestamped: token !== null })
}

/** POST /api/evidence/urls  { workspaceId }  ->  short-lived GET URLs for exactly the rows the caller may read. */
export async function downloadUrlsRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket) {
  const jwt = bearer(req)
  const { workspaceId } = await readJson<{ workspaceId: string }>(req)
  const { db } = await assertWorkspaceAccess(config, jwt, workspaceId)
  const rows = must<Row[]>(await db.from('evidence_items').select('id, storage_key, kind').eq('workspace_id', workspaceId), 'list the files')
  const urls: Record<string, string> = {}
  for (const row of rows) urls[row.id] = await bucket.presignDownload(row.storage_key, { attachment: (row.kind ?? 'photo') !== 'photo' })
  sendJson(res, 200, { urls, expiresIn: config.urlTtlSeconds })
}

/**
 * DELETE /api/evidence/:id  ->  removes the row (keeping a hash-chain tombstone), then the object.
 * The object is queued first, in the same transaction as the row, so a failed storage call is retried later
 * (sweepStorage) and a repeated request is harmless.
 */
export async function deleteEvidenceRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, id: string) {
  const jwt = bearer(req)
  if (!UUID.test(id)) throw new HttpError(400, 'bad_request', 'Invalid photo id.')
  const db = userBackend(config, jwt)
  const visible = must<Row[]>(await db.from('evidence_items').select('id, owner_id').eq('id', id), 'find the photo')
  if (visible.length === 0) throw new HttpError(404, 'not_found', 'Photo not found.')
  const key = rpcOrThrow<string | null>(await adminBackend(config).rpc('delete_evidence', { p_owner: visible[0].owner_id, p_id: id }), 'delete the photo')
  let cleanupPending = false
  if (key) {
    try {
      await bucket.delete(key)
      must(await adminBackend(config).from('pending_object_deletions').delete().eq('storage_key', key).select('id'), 'clear the cleanup queue')
    } catch (e) {
      cleanupPending = true
      console.error('[delete] object cleanup queued for retry:', e instanceof Error ? e.message : e)
    }
  }
  sendJson(res, 200, { deleted: 1, cleanupPending })
}

/**
 * POST /api/workspaces/:id/purge  { deleteProperty? }  ->  deletes every object under the property's prefix FIRST, then
 * every database row derived from the tenant's evidence (see purge_workspace in the migration) and writes a receipt
 * with counts only. A storage failure leaves the database untouched, and the whole call can be repeated.
 */
export async function purgeRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, workspaceId: string) {
  const jwt = bearer(req)
  const { owner } = await assertWorkspaceAccess(config, jwt, workspaceId)
  const raw = await readBody(req, 1024)
  let deleteProperty = false
  if (raw.length > 0) {
    try {
      deleteProperty = (JSON.parse(raw.toString('utf8')) as { deleteProperty?: unknown }).deleteProperty === true
    } catch {
      throw new HttpError(400, 'bad_json', 'The request body is not valid JSON.')
    }
  }
  const objectsDeleted = await bucket.deletePrefix(`${workspaceId}/`)
  const out = rpcOrThrow<{ rows_deleted: number; at_utc: string }>(
    await adminBackend(config).rpc('purge_workspace', { p_owner: owner, p_workspace: workspaceId, p_objects_deleted: objectsDeleted, p_delete_property: deleteProperty }),
    'purge the property',
  )
  // An upload that was in flight while the purge ran can leave an object behind; remove it too (best effort).
  const late = await bucket.deletePrefix(`${workspaceId}/`).catch(() => 0)
  sendJson(res, 200, { objectsDeleted: objectsDeleted + late, rowsDeleted: out.rows_deleted, atUtc: new Date(out.at_utc).toISOString() })
}

let lastSweep = 0
/**
 * Retries queued object deletions and removes objects of expired, never-finalized reservations. An object is deleted
 * first and its row after, so a failure here leaves the record that lets the next sweep try again.
 * Runs at most once a minute per process, from the upload route.
 */
export async function sweepStorage(config: ServerConfig, bucket: EvidenceBucket, options: { force?: boolean } = {}): Promise<number> {
  if (!options.force && Date.now() - lastSweep < 60_000) return 0
  lastSweep = Date.now()
  const admin = adminBackend(config)
  let removed = 0
  const queued = must<Row[]>(await admin.from('pending_object_deletions').select('id, storage_key').limit(25), 'read the cleanup queue')
  for (const q of queued) {
    await bucket.delete(q.storage_key)
    must(await admin.from('pending_object_deletions').delete().eq('id', q.id).select('id'), 'clear the cleanup queue')
    removed++
  }
  const expired = must<Row[]>(await admin.from('upload_reservations').select('id, storage_key').lt('expires_at', new Date().toISOString()).limit(25), 'read expired uploads')
  for (const e of expired) {
    await bucket.delete(e.storage_key)
    must(await admin.from('upload_reservations').delete().eq('id', e.id).select('id'), 'clear the expired upload')
    removed++
  }
  return removed
}
