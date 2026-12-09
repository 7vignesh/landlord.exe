import { DEFAULT_AUDIT_CONFIG } from '../audit/config'
import type { AuditConfig } from '../audit/types'
import { backend } from '../backend'
import { sha256HexOfText } from '../hash'
import { apiAsUser, putToStorage } from '../api'
import { ACCOUNT_STORE_LABEL } from '../store/evidenceStore'
import type { ShareEvent } from '../share'
import type { ChainRow } from '../hash'
import type {
  AuditRunRecord,
  ClaimView,
  EvidenceView,
  NewEvidence,
  PurgeReceipt,
  WorkspaceRepository,
  WorkspaceView,
} from './types'

/** Charges of ₹1,000 or more need an itemized invoice, until jurisdiction settings exist. */
export const APP_AUDIT_CONFIG: AuditConfig = { ...DEFAULT_AUDIT_CONFIG, itemizationThresholdCents: 100_000 }

export const DEFAULT_ROOM_NAMES = ['Living Room', 'Kitchen', 'Bedroom', 'Bathroom'] as const

// The Data API rows are untyped here: the schema lives in migrations/, not in TypeScript.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
type Result<T> = { data: T | null; error: { message: string; code?: string } | null }

function unwrap<T>(res: Result<T>, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}${res.error.code ? ` (${res.error.code})` : ''}`)
  return res.data as T
}

const utc = (value: string) => new Date(value).toISOString()

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const tokenKey = (workspaceId: string) => `hp:share-token:${workspaceId}`

export interface PropertySummary {
  id: string
  mode: 'protect' | 'dispute'
  name: string
  addressLabel: string
  leaseStart: string | null
  leaseEnd: string
  depositCents: number
}

export async function listProperties(): Promise<PropertySummary[]> {
  const rows = unwrap<Row[]>(await backend().from('workspaces').select('*').order('created_at', { ascending: false }), 'Could not load your properties')
  return rows.map((r) => ({
    id: r.id,
    mode: r.mode ?? 'protect',
    name: r.name,
    addressLabel: r.address_label ?? '',
    leaseStart: r.lease_start,
    leaseEnd: r.lease_end,
    depositCents: Number(r.deposit_cents),
  }))
}

export async function createProperty(input: {
  mode?: 'protect' | 'dispute'
  name: string
  addressLabel: string
  /** Required for protect; optional for a dispute. */
  leaseStart: string | null
  leaseEnd: string
  depositCents: number
}): Promise<string> {
  const b = backend()
  const ws = unwrap<Row>(
    await b
      .from('workspaces')
      .insert({
        mode: input.mode ?? 'protect',
        name: input.name,
        address_label: input.addressLabel || null,
        lease_start: input.leaseStart || null,
        lease_end: input.leaseEnd,
        deposit_cents: input.depositCents,
      })
      .select()
      .single(),
    'Could not create the property',
  )
  const rooms = await b.from('rooms').insert(DEFAULT_ROOM_NAMES.map((name, i) => ({ workspace_id: ws.id, name, sort: i + 1 }))).select()
  if (rooms.error) {
    await b.from('workspaces').delete().eq('id', ws.id)
    throw new Error(`Could not create the rooms: ${rooms.error.message}`)
  }
  return ws.id
}

export class BackendRepository implements WorkspaceRepository {
  readonly kind = 'backend' as const
  private readonly workspaceId: string

  constructor(workspaceId: string) {
    this.workspaceId = workspaceId
  }

  private async raw() {
    const b = backend()
    const id = this.workspaceId
    const [ws, rooms, evidence, tokens, chain, claims, links] = await Promise.all([
      b.from('workspaces').select('*').eq('id', id).maybeSingle(),
      b.from('rooms').select('*').eq('workspace_id', id).order('sort'),
      b.from('evidence_items').select('*').eq('workspace_id', id).order('captured_at'),
      b.from('timestamp_tokens').select('*'),
      b.from('hash_chain').select('*').eq('workspace_id', id).order('seq'),
      b.from('claims').select('*').eq('workspace_id', id).order('created_at'),
      b.from('share_links').select('*').eq('workspace_id', id).order('created_at', { ascending: false }).limit(1),
    ])
    const workspace = unwrap<Row | null>(ws, 'Could not load the property')
    if (!workspace) throw new Error('Property not found. It may belong to another account.')
    const link = unwrap<Row[]>(links, 'Could not load the share link')[0]
    const events = link
      ? unwrap<Row[]>(await b.from('share_events').select('*').eq('share_link_id', link.id).order('at_utc'), 'Could not load share events')
      : []
    return {
      workspace,
      rooms: unwrap<Row[]>(rooms, 'Could not load rooms'),
      evidence: unwrap<Row[]>(evidence, 'Could not load evidence'),
      tokens: unwrap<Row[]>(tokens, 'Could not load timestamp tokens'),
      chain: unwrap<Row[]>(chain, 'Could not load the hash chain'),
      claims: unwrap<Row[]>(claims, 'Could not load claims'),
      link,
      events,
    }
  }

  async downloadUrls(): Promise<Record<string, string>> {
    return (await apiAsUser<{ urls: Record<string, string> }>('/api/evidence/urls', { body: { workspaceId: this.workspaceId } })).urls
  }

  async chainRows(): Promise<ChainRow[]> {
    const rows = unwrap<Row[]>(await backend().from('hash_chain').select('*').eq('workspace_id', this.workspaceId).order('seq'), 'Could not read the hash chain')
    return rows.map((r) => ({ seq: r.seq, itemSha256: r.item_sha256, capturedAtUtc: utc(r.captured_at), prevHash: r.prev_hash, chainHash: r.chain_hash }))
  }

  async saveAuditRun(run: AuditRunRecord) {
    unwrap(
      await backend().from('audit_runs').insert({
        workspace_id: this.workspaceId,
        engine_version: run.engineVersion,
        rules_version: run.rulesVersion,
        input: run.input,
        result: run.result,
        input_sha256: run.inputSha256,
        result_sha256: run.resultSha256,
        bundle_id: run.bundleId,
      }).select('id'),
      'Could not save the calculation record',
    )
  }

  private async signedUrls(): Promise<Record<string, string>> {
    try {
      return (await apiAsUser<{ urls: Record<string, string> }>('/api/evidence/urls', { body: { workspaceId: this.workspaceId } })).urls
    } catch (e) {
      // Records still load without images; the cards say the photo is unavailable.
      console.warn('Could not get photo links:', e instanceof Error ? e.message : e)
      return {}
    }
  }

  async load(): Promise<WorkspaceView> {
    // Records first: links are requested only for a property the user can actually open.
    const raw = await this.raw()
    const urls = raw.evidence.length > 0 ? await this.signedUrls() : {}
    const evidenceIds = new Set(raw.evidence.map((e) => e.id))
    const tokenByItem = new Map(raw.tokens.filter((t) => evidenceIds.has(t.evidence_item_id)).map((t) => [t.evidence_item_id, t]))
    const chainByItem = new Map(raw.chain.map((c) => [c.evidence_item_id, c]))

    const evidence: EvidenceView[] = raw.evidence.map((e) => {
      const token = tokenByItem.get(e.id)
      const chain = chainByItem.get(e.id)
      return {
        id: e.id,
        kind: e.kind ?? 'photo',
        inPacket: e.in_packet ?? true,
        roomId: e.room_id ?? '',
        phase: e.phase,
        baselineItemId: e.baseline_item_id ?? undefined,
        sha256: e.sha256,
        bytes: Number(e.bytes),
        mime: e.mime,
        capturedAtUtc: utc(e.captured_at),
        provenance: e.provenance,
        exifDateTimeOriginal: e.exif_datetime_original ?? undefined,
        exifOffset: e.exif_offset ?? undefined,
        flags: e.flags ?? [],
        tags: e.tags ?? [],
        note: e.note ?? '',
        timestamp:
          token && token.status === 'ok'
            ? { tsaName: token.tsa_name, tsaUrl: token.tsa_url, genTimeUtc: utc(token.gen_time), simulated: false, tsrBase64: token.tsr_base64, stampedFor: token.stamped_for ?? 'capture' }
            : undefined,
        chain: chain ? { seq: chain.seq, chainHash: chain.chain_hash } : undefined,
        imageUrl: urls[e.id] ?? '',
      } satisfies EvidenceView
    })

    const w = raw.workspace
    return {
      id: w.id,
      isDemo: false,
      mode: w.mode ?? 'protect',
      name: w.name,
      addressLabel: w.address_label ?? '',
      lease: { startISO: w.lease_start ?? null, endISO: w.lease_end, depositCents: Number(w.deposit_cents) },
      config: APP_AUDIT_CONFIG,
      rooms: raw.rooms.map((r) => ({ id: r.id, name: r.name, sort: r.sort })),
      evidence,
      claims: raw.claims.map(
        (c): ClaimView => ({
          id: c.id,
          description: c.description,
          category: c.category,
          amountCents: Number(c.amount_cents),
          defectTag: c.defect_tag ?? undefined,
          roomId: c.room_id ?? undefined,
          baselineItemId: c.baseline_item_id ?? undefined,
          moveOutItemId: c.move_out_item_id ?? undefined,
          invoiceItemId: c.invoice_item_id ?? undefined,
          invoice:
            c.invoice_ref || c.invoice_total_cents != null
              ? { ref: c.invoice_ref ?? undefined, totalCents: c.invoice_total_cents != null ? Number(c.invoice_total_cents) : undefined }
              : undefined,
          ageAtMoveInMonths: c.age_at_move_in_months ?? 0,
        }),
      ),
      share: {
        token: localStorage.getItem(tokenKey(w.id)) ?? undefined,
        events: raw.events.map((e): ShareEvent => ({ kind: e.kind, atUtc: utc(e.at_utc) })),
      },
      disclaimer: 'Not legal advice. Deposit rules vary by jurisdiction.',
      storageLabel: ACCOUNT_STORE_LABEL,
    }
  }

  async chainTip() {
    const row = unwrap<Row | null>(
      await backend().from('hash_chain').select('seq, chain_hash').eq('workspace_id', this.workspaceId).order('seq', { ascending: false }).limit(1).maybeSingle(),
      'Could not read the hash chain',
    )
    return row ? { seq: row.seq as number, chainHash: row.chain_hash as string } : undefined
  }

  async addEvidence(input: NewEvidence) {
    const b = backend()
    // 1. A presigned PUT under this workspace's prefix (the server checks access through RLS first).
    const upload = await apiAsUser<{ key: string; url: string; headers: Record<string, string> }>('/api/evidence/upload-url', {
      body: { workspaceId: this.workspaceId, mime: input.mime, bytes: input.bytes.length, sha256: input.sha256, kind: input.kind ?? 'photo' },
    })
    // 2. The record, as the user.
    const item = unwrap<Row>(
      await b
        .from('evidence_items')
        .insert({
          workspace_id: this.workspaceId,
          kind: input.kind ?? 'photo',
          in_packet: input.inPacket ?? true,
          room_id: input.roomId || null,
          phase: input.phase,
          baseline_item_id: input.baselineItemId ?? null,
          storage_key: upload.key,
          sha256: input.sha256,
          mime: input.mime,
          bytes: input.bytes.length,
          captured_at: input.capturedAtUtc,
          provenance: input.provenance,
          exif_datetime_original: input.exifDateTimeOriginal ?? null,
          exif_offset: input.exifOffset ?? null,
          flags: input.flags,
          tags: input.tags,
          note: input.note || null,
        })
        .select()
        .single(),
      'Could not save the photo record',
    )
    try {
      if (input.timestamp) {
        unwrap(
          await b.from('timestamp_tokens').insert({
            evidence_item_id: item.id,
            tsa_name: input.timestamp.tsaName,
            tsa_url: input.timestamp.tsaUrl,
            tsr_base64: input.timestamp.tsrBase64,
            gen_time: input.timestamp.genTimeUtc,
            stamped_for: input.timestamp.stampedFor ?? 'capture',
            status: 'ok',
          }),
          'Could not save the timestamp token',
        )
      }
      if (input.chain) {
        unwrap(
          await b.from('hash_chain').insert({
            workspace_id: this.workspaceId,
            evidence_item_id: item.id,
            seq: input.chain.seq,
            item_sha256: input.chain.itemSha256,
            captured_at: input.chain.capturedAtUtc,
            prev_hash: input.chain.prevHash,
            chain_hash: input.chain.chainHash,
          }),
          'Could not extend the hash chain',
        )
      }
      // 3. The bytes, straight to storage. Storage rejects them unless SSE-S3 and the SHA-256 match.
      await putToStorage(upload.url, upload.headers, input.bytes)
    } catch (error) {
      // Removes the row (and its token and chain rows) and any object, so nothing is left half-saved.
      await apiAsUser(`/api/evidence/${item.id}`, { method: 'DELETE' }).catch(() => undefined)
      throw error
    }
  }

  async updateEvidence(id: string, patch: { note?: string; tags?: string[]; inPacket?: boolean }) {
    const update: Row = {}
    if (patch.note !== undefined) update.note = patch.note || null
    if (patch.tags !== undefined) update.tags = patch.tags
    if (patch.inPacket !== undefined) update.in_packet = patch.inPacket
    if (Object.keys(update).length === 0) return
    unwrap(await backend().from('evidence_items').update(update).eq('id', id).select(), 'Could not update the photo')
  }

  async removeEvidence(id: string) {
    await apiAsUser(`/api/evidence/${id}`, { method: 'DELETE' })
  }

  async saveClaim(claim: ClaimView) {
    unwrap(
      await backend()
        .from('claims')
        .upsert(
          {
            id: claim.id,
            workspace_id: this.workspaceId,
            description: claim.description,
            category: claim.category,
            amount_cents: claim.amountCents,
            defect_tag: claim.defectTag || null,
            room_id: claim.roomId || null,
            baseline_item_id: claim.baselineItemId || null,
            move_out_item_id: claim.moveOutItemId || null,
            invoice_item_id: claim.invoiceItemId || null,
            invoice_ref: claim.invoice?.ref || null,
            invoice_total_cents: claim.invoice?.totalCents ?? null,
            age_at_move_in_months: claim.ageAtMoveInMonths ?? 0,
          },
          { onConflict: 'id' },
        )
        .select(),
      'Could not save the claim',
    )
  }

  async removeClaim(id: string) {
    unwrap(await backend().from('claims').delete().eq('id', id).select(), 'Could not delete the claim')
  }

  private async latestLinkId(): Promise<string | undefined> {
    const rows = unwrap<Row[]>(
      await backend().from('share_links').select('id').eq('workspace_id', this.workspaceId).order('created_at', { ascending: false }).limit(1),
      'Could not read the share link',
    )
    return rows[0]?.id
  }

  async createShareLink() {
    const b = backend()
    const token = randomToken()
    const link = unwrap<Row>(
      await b
        .from('share_links')
        .insert({
          workspace_id: this.workspaceId,
          token_hash: await sha256HexOfText(token),
          expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        })
        .select()
        .single(),
      'Could not create the share link',
    )
    unwrap(await b.from('share_events').insert({ share_link_id: link.id, kind: 'created' }).select(), 'Could not log the link')
    // Only the hash is stored server-side, so this device keeps the token to show the link again.
    localStorage.setItem(tokenKey(this.workspaceId), token)
    return { token }
  }

  async markNoticeSent() {
    const linkId = await this.latestLinkId()
    if (!linkId) throw new Error('Create a share link first.')
    unwrap(await backend().from('share_events').insert({ share_link_id: linkId, kind: 'notice_sent' }).select(), 'Could not log the notice')
  }

  async revokeShareLink() {
    const linkId = await this.latestLinkId()
    if (!linkId) throw new Error('There is no share link to revoke.')
    unwrap(await backend().from('share_events').insert({ share_link_id: linkId, kind: 'revoked' }).select(), 'Could not revoke the link')
    localStorage.removeItem(tokenKey(this.workspaceId))
  }

  async purge(): Promise<PurgeReceipt> {
    // The server deletes the rows as the user (RLS) and the S3 objects under this workspace's prefix.
    const receipt = await apiAsUser<PurgeReceipt>(`/api/workspaces/${this.workspaceId}/purge`, { method: 'POST' })
    localStorage.removeItem(tokenKey(this.workspaceId))
    return receipt
  }
}
const repos = new Map<string, BackendRepository>()
export function backendRepository(workspaceId: string): BackendRepository {
  let repo = repos.get(workspaceId)
  if (!repo) {
    repo = new BackendRepository(workspaceId)
    repos.set(workspaceId, repo)
  }
  return repo
}
