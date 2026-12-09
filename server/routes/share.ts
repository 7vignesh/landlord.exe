import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError, adminBackend, must, type Backend } from '../backend'
import type { ServerConfig } from '../config'
import { SHA256_HEX, SHARE_TOKEN, clientIp, rateLimiter, readJson, sendJson } from '../http'
import type { EvidenceBucket } from '../s3'
import { deriveShareStatus, type ShareEvent } from '../../src/lib/share'
import type { ShareSnapshot } from '../../src/lib/shareSnapshot'
import { canonicalize } from '../../src/lib/verify/canonical'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

/** Per caller address, per link, and one overall cap, so rotating addresses does not remove every limit. Process-local. */
const limitByIp = rateLimiter(120, 60_000)
const limitByToken = rateLimiter(90, 60_000)
const limitAll = rateLimiter(1200, 60_000)
const limit = (req: IncomingMessage, token: string) => {
  limitAll('all')
  limitByToken(token)
  limitByIp(clientIp(req))
}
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
  const events = must<Row[]>(await db.from('share_events').select('kind, at_utc, snapshot_sha256').eq('share_link_id', link.id).order('at_utc'), 'read the link history')
  if (events.some((e) => e.kind === 'revoked')) throw new HttpError(404, 'not_found', 'This link was revoked by the tenant.')
  return {
    db,
    link,
    events: events.map((e): ShareEvent => ({ kind: e.kind, atUtc: iso(e.at_utc), ...(e.snapshot_sha256 ? { snapshotSha256: e.snapshot_sha256 } : {}) })),
  }
}

type Content = Pick<ShareSnapshot, 'workspace' | 'rooms' | 'claims'> & { evidence: (Omit<ShareSnapshot['evidence'][number], 'imageUrl'> & { storageKey: string })[] }

/**
 * What the landlord sees, minus links and visit data. Only items the tenant included are present: photos unless
 * excluded, documents only when included. Its SHA-256 identifies exactly what an acknowledgement refers to.
 */
async function packetContent(db: Backend, wsId: string): Promise<Content> {
  const [ws, rooms, evidence, chain, claims] = await Promise.all([
    db.from('workspaces').select('name, address_label, mode, lease_start, lease_end, deposit_cents').eq('id', wsId).single(),
    db.from('rooms').select('id, name, sort').eq('workspace_id', wsId).order('sort'),
    db.from('evidence_items').select('*').eq('workspace_id', wsId).eq('in_packet', true).order('captured_at'),
    db.from('hash_chain').select('evidence_item_id, seq, chain_hash').eq('workspace_id', wsId),
    db.from('claims').select('*').eq('workspace_id', wsId).order('created_at'),
  ])
  const workspace = must<Row>(ws, 'load the property')
  const items = must<Row[]>(evidence, 'load the evidence')
  const ids = items.map((e) => e.id)
  const included = new Set<string>(ids)
  const tokens = ids.length
    ? must<Row[]>(await db.from('timestamp_tokens').select('evidence_item_id, tsa_name, tsa_url, gen_time, status, stamped_for, validation').in('evidence_item_id', ids), 'load the timestamps')
    : []
  const tokenBy = new Map(tokens.filter((t) => t.status === 'ok').map((t) => [t.evidence_item_id, t]))
  const chainBy = new Map(must<Row[]>(chain, 'load the hash chain').map((c) => [c.evidence_item_id, c]))
  return {
    workspace: {
      name: workspace.name,
      addressLabel: workspace.address_label ?? '',
      mode: workspace.mode ?? 'protect',
      leaseStart: workspace.lease_start ?? null,
      leaseEnd: workspace.lease_end,
      depositCents: Number(workspace.deposit_cents),
    },
    rooms: must<Row[]>(rooms, 'load the rooms').map((r) => ({ id: r.id, name: r.name, sort: r.sort })),
    evidence: items.map((e) => {
      const t = tokenBy.get(e.id)
      const c = chainBy.get(e.id)
      return {
        id: e.id,
        kind: e.kind ?? 'photo',
        roomId: e.room_id ?? '',
        phase: e.phase,
        baselineItemId: e.baseline_item_id && included.has(e.baseline_item_id) ? e.baseline_item_id : undefined,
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
        // validation: only 'server_validated' rows were checked by this server; anything else is a recorded, unchecked token.
        timestamp: t ? { tsaName: t.tsa_name, tsaUrl: t.tsa_url, genTimeUtc: iso(t.gen_time), stampedFor: t.stamped_for ?? 'capture', validation: t.validation === 'server_validated' ? 'server_validated' : 'legacy_unvalidated' } : undefined,
        chain: c ? { seq: c.seq, chainHash: c.chain_hash } : undefined,
        storageKey: e.storage_key,
      }
    }),
    claims: must<Row[]>(claims, 'load the claims').map((c) => ({
      id: c.id,
      description: c.description,
      category: c.category,
      amountCents: Number(c.amount_cents),
      defectTag: c.defect_tag ?? undefined,
      roomId: c.room_id ?? undefined,
      baselineItemId: c.baseline_item_id && included.has(c.baseline_item_id) ? c.baseline_item_id : undefined,
      moveOutItemId: c.move_out_item_id && included.has(c.move_out_item_id) ? c.move_out_item_id : undefined,
      invoice:
        c.invoice_ref || c.invoice_total_cents != null
          ? { ref: c.invoice_ref ?? undefined, totalCents: c.invoice_total_cents != null ? Number(c.invoice_total_cents) : undefined }
          : undefined,
      invoiceItemId: c.invoice_item_id && included.has(c.invoice_item_id) ? c.invoice_item_id : undefined,
      ageAtMoveInMonths: c.age_at_move_in_months ?? 0,
    })),
  }
}

/** SHA-256 of the canonical content, without storage keys (which are internal and never shown). */
export function contentDigest(content: Content): string {
  const visible = { ...content, evidence: content.evidence.map(({ storageKey: _key, ...rest }) => rest) }
  return createHash('sha256').update(canonicalize(visible)).digest('hex')
}

/** GET /api/share/:token  ->  read-only packet snapshot; logs an `opened` event. */
export async function shareRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, bucket: EvidenceBucket, token: string) {
  limit(req, token)
  const { db, link, events } = await findLink(config, token)
  const content = await packetContent(db, link.workspace_id)
  const now = new Date().toISOString()
  // What the visitor is told: whether anyone acknowledged through this link. Their own visits do not count as an
  // acknowledgement, so `opened` events are left out here (the tenant still sees them).
  const statusAtOpen = deriveShareStatus(events.filter((e) => e.kind !== 'opened'), now)
  // Log the visit, but not again for a refresh within 30 seconds, so the record stays meaningful.
  const lastOpen = events.filter((e) => e.kind === 'opened').at(-1)
  if (!lastOpen || Date.now() - Date.parse(lastOpen.atUtc) > OPEN_DEDUPE_MS) {
    must(await db.from('share_events').insert({ share_link_id: link.id, owner_id: link.owner_id, kind: 'opened' }).select('id'), 'log the visit')
  }
  const snapshot: ShareSnapshot = {
    workspace: content.workspace,
    rooms: content.rooms,
    claims: content.claims,
    evidence: await Promise.all(
      content.evidence.map(async ({ storageKey, ...e }) => ({ ...e, imageUrl: await bucket.presignDownload(storageKey, { attachment: e.kind !== 'photo' }) })),
    ),
    events,
    statusAtOpen,
    acknowledged: events.some((e) => e.kind === 'acknowledged'),
    snapshotSha256: contentDigest(content),
    expiresAtUtc: iso(link.expires_at),
    urlTtlSeconds: config.urlTtlSeconds,
  }
  sendJson(res, 200, snapshot)
}

/**
 * POST /api/share/:token/acknowledge  { snapshotSha256 }  ->  records one acknowledgement, bound to the packet the
 * visitor saw. If the tenant changed the packet in the meantime, the digests differ and the visitor is asked to reload.
 * Identity is not verified: anyone with the link can acknowledge.
 */
export async function acknowledgeRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig, token: string) {
  limit(req, token)
  if (!SHARE_TOKEN.test(token)) throw new HttpError(404, 'not_found', 'This link is not valid.')
  const body = await readJson<{ snapshotSha256?: string }>(req)
  if (!body.snapshotSha256 || !SHA256_HEX.test(body.snapshotSha256)) throw new HttpError(400, 'bad_request', 'Reload the page and try again.')
  const { db, link, events } = await findLink(config, token)
  const existing = events.find((e) => e.kind === 'acknowledged')
  if (existing) return sendJson(res, 200, { acknowledged: true, atUtc: existing.atUtc, snapshotSha256: existing.snapshotSha256 ?? null })
  const current = contentDigest(await packetContent(db, link.workspace_id))
  if (current !== body.snapshotSha256) throw new HttpError(409, 'packet_changed', 'The tenant has updated this packet since you opened it. Reload to see the current version.')
  const inserted = await db.from('share_events').insert({ share_link_id: link.id, owner_id: link.owner_id, kind: 'acknowledged', snapshot_sha256: current }).select('at_utc').single()
  if (inserted.error?.code === '23505') {
    // Another request recorded it first (unique index: one acknowledgement per link). Report that one.
    const first = must<Row[]>(await db.from('share_events').select('at_utc, snapshot_sha256').eq('share_link_id', link.id).eq('kind', 'acknowledged').limit(1), 'read the acknowledgement')[0]
    return sendJson(res, 200, { acknowledged: true, atUtc: iso(first.at_utc), snapshotSha256: first.snapshot_sha256 ?? null })
  }
  const row = must<Row>(inserted, 'record the acknowledgement')
  sendJson(res, 200, { acknowledged: true, atUtc: iso(row.at_utc), snapshotSha256: current })
}
