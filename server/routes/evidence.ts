import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError, must, userBackend } from '../backend'
import type { ServerConfig } from '../config'
import { SHA256_HEX, UUID, bearer, readJson, sendJson } from '../http'
import type { EvidenceBucket } from '../s3'

const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
const DOCUMENT_MIME = new Set([...PHOTO_MIME, 'application/pdf'])
const KINDS = new Set(['photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document'])
const MAX_BYTES = 15 * 1024 * 1024
/** Per-workspace limits, so one account cannot run the free-tier bucket out. */
export const QUOTA = { items: 100, bytes: 300 * 1024 * 1024 }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

/** Proves the caller can see the workspace, by asking the database as the caller (RLS decides). */
async function assertWorkspaceAccess(config: ServerConfig, jwt: string, workspaceId: string) {
  if (!UUID.test(workspaceId)) throw new HttpError(400, 'bad_request', 'Invalid property id.')
  const db = userBackend(config, jwt)
  const rows = must<Row[]>(await db.from('workspaces').select('id, name').eq('id', workspaceId).limit(1), 'check the property')
  if (rows.length === 0) throw new HttpError(404, 'not_found', 'Property not found.')
  return { db, workspace: rows[0] }
}

/** POST /api/evidence/upload-url  { workspaceId, mime, bytes, sha256 }  ->  presigned PUT under the workspace prefix. */
export async function uploadUrlRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket) {
  const jwt = bearer(req)
  const body = await readJson<{ workspaceId: string; mime: string; bytes: number; sha256: string; kind?: string }>(req)
  const kind = body.kind ?? 'photo'
  if (!KINDS.has(kind)) throw new HttpError(400, 'bad_request', 'Unknown kind of evidence.')
  if (!(kind === 'photo' ? PHOTO_MIME : DOCUMENT_MIME).has(body.mime)) {
    throw new HttpError(400, 'bad_request', kind === 'photo' ? 'Use a JPEG, PNG, WebP or HEIC photo.' : 'Use a PDF, or a JPEG, PNG, WebP or HEIC image of the document.')
  }
  if (!Number.isSafeInteger(body.bytes) || body.bytes < 1 || body.bytes > MAX_BYTES) throw new HttpError(400, 'bad_request', 'Photos must be under 15 MB.')
  if (!SHA256_HEX.test(body.sha256)) throw new HttpError(400, 'bad_request', 'Invalid SHA-256.')
  const { db } = await assertWorkspaceAccess(config, jwt, body.workspaceId)
  const existing = must<Row[]>(await db.from('evidence_items').select('bytes').eq('workspace_id', body.workspaceId), 'check the storage used')
  const used = existing.reduce((n, r) => n + Number(r.bytes), 0)
  if (existing.length >= QUOTA.items || used + body.bytes > QUOTA.bytes) {
    throw new HttpError(413, 'quota_exceeded', `This property has reached its limit of ${QUOTA.items} files or ${QUOTA.bytes / 1024 / 1024} MB. Remove something you no longer need first.`)
  }

  const key = `${body.workspaceId}/${randomUUID()}`
  const { url, headers } = await bucket.presignUpload(key, body.mime, body.sha256)
  sendJson(res, 200, { key, url, headers, expiresIn: config.urlTtlSeconds })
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

/** DELETE /api/evidence/:id  ->  deletes the row as the caller (RLS), then its object. */
export async function deleteEvidenceRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, id: string) {
  const jwt = bearer(req)
  if (!UUID.test(id)) throw new HttpError(400, 'bad_request', 'Invalid photo id.')
  const db = userBackend(config, jwt)
  const rows = must<Row[]>(await db.from('evidence_items').delete().eq('id', id).select('storage_key'), 'delete the photo')
  if (rows.length === 0) throw new HttpError(404, 'not_found', 'Photo not found.')
  await bucket.delete(rows[0].storage_key)
  sendJson(res, 200, { deleted: 1 })
}

/**
 * POST /api/workspaces/:id/purge  ->  deletes every photo object, evidence row (with its tokens and
 * hash-chain rows) and share link for one property, then writes a receipt with counts only.
 */
export async function purgeRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, workspaceId: string) {
  const jwt = bearer(req)
  const { db, workspace } = await assertWorkspaceAccess(config, jwt, workspaceId)

  const evidence = must<Row[]>(await db.from('evidence_items').select('id').eq('workspace_id', workspaceId), 'count the photos')
  const ids = evidence.map((e) => e.id)
  const tokens = ids.length ? must<Row[]>(await db.from('timestamp_tokens').select('id').in('evidence_item_id', ids), 'count the tokens') : []
  const chain = must<Row[]>(await db.from('hash_chain').select('id').eq('workspace_id', workspaceId), 'count the hash chain')
  const links = must<Row[]>(await db.from('share_links').select('id').eq('workspace_id', workspaceId), 'count the share links')
  const events = links.length ? must<Row[]>(await db.from('share_events').select('id').in('share_link_id', links.map((l) => l.id)), 'count the share events') : []

  must(await db.from('evidence_items').delete().eq('workspace_id', workspaceId).select('id'), 'delete the photos')
  must(await db.from('share_links').delete().eq('workspace_id', workspaceId).select('id'), 'delete the share links')
  const objectsDeleted = await bucket.deletePrefix(`${workspaceId}/`)
  const rowsDeleted = evidence.length + tokens.length + chain.length + links.length + events.length

  const receipt = must<Row>(
    await db
      .from('purge_receipts')
      .insert({ workspace_id: workspaceId, workspace_label: workspace.name, objects_deleted: objectsDeleted, rows_deleted: rowsDeleted })
      .select()
      .single(),
    'save the purge receipt',
  )
  sendJson(res, 200, { objectsDeleted, rowsDeleted, atUtc: new Date(receipt.at_utc).toISOString() })
}
