import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError, adminBackend, must } from '../backend'
import type { ServerConfig } from '../config'
import { SHARE_TOKEN, clientIp, rateLimiter, sendJson } from '../http'
import type { EvidenceBucket } from '../s3'
import { deriveShareStatus, type ShareEvent } from '../../src/lib/share'
import type { ShareSnapshot } from '../../src/lib/shareSnapshot'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

const limit = rateLimiter(120, 60_000)
const OPEN_DEDUPE_MS = 30_000
const iso = (v: string) => new Date(v).toISOString()

/**
 * Finds the link for a token. This is the only place the server uses service_role: the token itself
 * is the landlord's credential, and only its SHA-256 is stored, so the lookup is by hash.
 */
async function findLink(config: ServerConfig, token: string) {
  if (!SHARE_TOKEN.test(token)) throw new HttpError(404, 'not_found', 'This link is not valid.')
  const hash = createHash('sha256').update(token).digest('hex')
  const db = adminBackend(config)
  const link = must<Row | null>(await db.from('share_links').select('*').eq('token_hash', hash).maybeSingle(), 'open the link')
  if (!link || Date.parse(link.expires_at) <= Date.now()) throw new HttpError(404, 'not_found', 'This link is not valid or has expired.')
  const events = must<Row[]>(await db.from('share_events').select('kind, at_utc').eq('share_link_id', link.id).order('at_utc'), 'read the link history')
  if (events.some((e) => e.kind === 'revoked')) throw new HttpError(404, 'not_found', 'This link was revoked by the tenant.')
  return { db, link, events: events.map((e): ShareEvent => ({ kind: e.kind, atUtc: iso(e.at_utc) })) }
}

/** GET /api/share/:token  ->  read-only packet snapshot; logs an `opened` event. */
export async function shareRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, token: string) {
  limit(clientIp(req))
  const { db, link, events } = await findLink(config, token)
  const wsId = link.workspace_id

  const [ws, rooms, evidence, chain, claims] = await Promise.all([
    db.from('workspaces').select('name, address_label, lease_start, lease_end, deposit_cents').eq('id', wsId).single(),
    db.from('rooms').select('id, name, sort').eq('workspace_id', wsId).order('sort'),
    db.from('evidence_items').select('*').eq('workspace_id', wsId).order('captured_at'),
    db.from('hash_chain').select('evidence_item_id, seq, chain_hash').eq('workspace_id', wsId),
    db.from('claims').select('*').eq('workspace_id', wsId).order('created_at'),
  ])
  const workspace = must<Row>(ws, 'load the property')
  const items = must<Row[]>(evidence, 'load the photos')
  const ids = items.map((e) => e.id)
  const tokens = ids.length ? must<Row[]>(await db.from('timestamp_tokens').select('evidence_item_id, tsa_name, tsa_url, gen_time, status').in('evidence_item_id', ids), 'load the timestamps') : []
  const tokenBy = new Map(tokens.filter((t) => t.status === 'ok').map((t) => [t.evidence_item_id, t]))
  const chainBy = new Map(must<Row[]>(chain, 'load the hash chain').map((c) => [c.evidence_item_id, c]))

  const now = new Date().toISOString()
  // What the landlord is told: whether THEY have acknowledged. Their own visits do not count as an
  // acknowledgement, so `opened` events are left out here (the tenant still sees them).
  const statusAtOpen = deriveShareStatus(events.filter((e) => e.kind !== 'opened'), now)
  // Log the visit, but not again for a refresh within 30 seconds, so the evidence log stays meaningful.
  const lastOpen = events.filter((e) => e.kind === 'opened').at(-1)
  if (!lastOpen || Date.now() - Date.parse(lastOpen.atUtc) > OPEN_DEDUPE_MS) {
    must(await db.from('share_events').insert({ share_link_id: link.id, owner_id: link.owner_id, kind: 'opened' }).select('id'), 'log the visit')
  }

  const snapshot: ShareSnapshot = {
    workspace: {
      name: workspace.name,
      addressLabel: workspace.address_label ?? '',
      leaseStart: workspace.lease_start,
      leaseEnd: workspace.lease_end,
      depositCents: Number(workspace.deposit_cents),
    },
    rooms: must<Row[]>(rooms, 'load the rooms').map((r) => ({ id: r.id, name: r.name, sort: r.sort })),
    evidence: await Promise.all(
      items.map(async (e) => {
        const t = tokenBy.get(e.id)
        const c = chainBy.get(e.id)
        return {
          id: e.id,
          roomId: e.room_id,
          phase: e.phase,
          baselineItemId: e.baseline_item_id ?? undefined,
          sha256: e.sha256,
          bytes: Number(e.bytes),
          mime: e.mime,
          capturedAtUtc: iso(e.captured_at),
          provenance: e.provenance,
          exifDateTimeOriginal: e.exif_datetime_original ?? undefined,
          exifOffset: e.exif_offset ?? undefined,
          flags: e.flags ?? [],
          tags: e.tags ?? [],
          note: e.note ?? '',
          timestamp: t ? { tsaName: t.tsa_name, tsaUrl: t.tsa_url, genTimeUtc: iso(t.gen_time) } : undefined,
          chain: c ? { seq: c.seq, chainHash: c.chain_hash } : undefined,
          imageUrl: await bucket.presignDownload(e.storage_key),
        }
      }),
    ),
    claims: must<Row[]>(claims, 'load the claims').map((c) => ({
      id: c.id,
      description: c.description,
      category: c.category,
      amountCents: Number(c.amount_cents),
      defectTag: c.defect_tag ?? undefined,
      roomId: c.room_id ?? undefined,
      baselineItemId: c.baseline_item_id ?? undefined,
      moveOutItemId: c.move_out_item_id ?? undefined,
      invoice:
        c.invoice_ref || c.invoice_total_cents != null
          ? { ref: c.invoice_ref ?? undefined, totalCents: c.invoice_total_cents != null ? Number(c.invoice_total_cents) : undefined }
          : undefined,
      ageAtMoveInMonths: c.age_at_move_in_months ?? 0,
    })),
    events,
    statusAtOpen,
    acknowledged: events.some((e) => e.kind === 'acknowledged'),
    expiresAtUtc: iso(link.expires_at),
    urlTtlSeconds: config.urlTtlSeconds,
  }
  sendJson(res, 200, snapshot)
}

/** POST /api/share/:token/acknowledge  ->  records the landlord's acknowledgement once. */
export async function acknowledgeRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, token: string) {
  limit(clientIp(req))
  const { db, link, events } = await findLink(config, token)
  const existing = events.find((e) => e.kind === 'acknowledged')
  if (existing) return sendJson(res, 200, { acknowledged: true, atUtc: existing.atUtc })
  const row = must<Row>(
    await db.from('share_events').insert({ share_link_id: link.id, owner_id: link.owner_id, kind: 'acknowledged' }).select('at_utc').single(),
    'record the acknowledgement',
  )
  sendJson(res, 200, { acknowledged: true, atUtc: iso(row.at_utc) })
}
