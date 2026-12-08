import { DEFAULT_AUDIT_CONFIG } from '../audit/config'
import type { AuditConfig } from '../audit/types'
import { backend } from '../backend'
import { sha256HexOfText } from '../hash'
import { evidenceStore } from '../store/evidenceStore'
import type { ShareEvent } from '../share'
import type {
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
  name: string
  addressLabel: string
  leaseStart: string
  leaseEnd: string
  depositCents: number
}

export async function listProperties(): Promise<PropertySummary[]> {
  const rows = unwrap<Row[]>(await backend().from('workspaces').select('*').order('created_at', { ascending: false }), 'Could not load your properties')
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    addressLabel: r.address_label ?? '',
    leaseStart: r.lease_start,
    leaseEnd: r.lease_end,
    depositCents: Number(r.deposit_cents),
  }))
}

export async function createProperty(input: {
  name: string
  addressLabel: string
  leaseStart: string
  leaseEnd: string
  depositCents: number
}): Promise<string> {
  const b = backend()
  const ws = unwrap<Row>(
    await b
      .from('workspaces')
      .insert({
        name: input.name,
        address_label: input.addressLabel || null,
        lease_start: input.leaseStart,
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
  private readonly urls = new Map<string, string>()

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

  private async urlFor(storageKey: string): Promise<string> {
    const cached = this.urls.get(storageKey)
    if (cached) return cached
    const file = await evidenceStore().get(storageKey)
    if (!file) return ''
    const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.mime }))
    this.urls.set(storageKey, url)
    return url
  }

  async load(): Promise<WorkspaceView> {
    const raw = await this.raw()
    const evidenceIds = new Set(raw.evidence.map((e) => e.id))
    const tokenByItem = new Map(raw.tokens.filter((t) => evidenceIds.has(t.evidence_item_id)).map((t) => [t.evidence_item_id, t]))
    const chainByItem = new Map(raw.chain.map((c) => [c.evidence_item_id, c]))

    const evidence: EvidenceView[] = await Promise.all(
      raw.evidence.map(async (e) => {
        const token = tokenByItem.get(e.id)
        const chain = chainByItem.get(e.id)
        return {
          id: e.id,
          roomId: e.room_id,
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
              ? { tsaName: token.tsa_name, tsaUrl: token.tsa_url, genTimeUtc: utc(token.gen_time), simulated: false, tsrBase64: token.tsr_base64 }
              : undefined,
          chain: chain ? { seq: chain.seq, chainHash: chain.chain_hash } : undefined,
          imageUrl: await this.urlFor(e.storage_key),
        } satisfies EvidenceView
      }),
    )

    const w = raw.workspace
    return {
      id: w.id,
      isDemo: false,
      name: w.name,
      addressLabel: w.address_label ?? '',
      lease: { startISO: w.lease_start, endISO: w.lease_end, depositCents: Number(w.deposit_cents) },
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
      storageLabel: evidenceStore().label,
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
    const storageKey = `${this.workspaceId}/${crypto.randomUUID()}`
    const item = unwrap<Row>(
      await b
        .from('evidence_items')
        .insert({
          workspace_id: this.workspaceId,
          room_id: input.roomId,
          phase: input.phase,
          baseline_item_id: input.baselineItemId ?? null,
          storage_key: storageKey,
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
      await evidenceStore().put(storageKey, input.bytes, input.mime)
    } catch (error) {
      await b.from('evidence_items').delete().eq('id', item.id) // cascades the token and chain rows
      throw error
    }
  }

  async updateEvidence(id: string, patch: { note?: string; tags?: string[] }) {
    const update: Row = {}
    if (patch.note !== undefined) update.note = patch.note || null
    if (patch.tags !== undefined) update.tags = patch.tags
    if (Object.keys(update).length === 0) return
    unwrap(await backend().from('evidence_items').update(update).eq('id', id).select(), 'Could not update the photo')
  }

  async removeEvidence(id: string) {
    const b = backend()
    const row = unwrap<Row | null>(await b.from('evidence_items').select('storage_key').eq('id', id).maybeSingle(), 'Could not find the photo')
    unwrap(await b.from('evidence_items').delete().eq('id', id).select(), 'Could not delete the photo')
    if (row) {
      await evidenceStore().delete(row.storage_key)
      const url = this.urls.get(row.storage_key)
      if (url) URL.revokeObjectURL(url)
      this.urls.delete(row.storage_key)
    }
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

  async purge(): Promise<PurgeReceipt> {
    const b = backend()
    const raw = await this.raw()
    const evidenceIds = new Set(raw.evidence.map((e) => e.id))
    const rowsDeleted =
      raw.evidence.length +
      raw.tokens.filter((t) => evidenceIds.has(t.evidence_item_id)).length +
      raw.chain.length +
      (raw.link ? 1 : 0) +
      raw.events.length
    unwrap(await b.from('evidence_items').delete().eq('workspace_id', this.workspaceId).select(), 'Could not delete the evidence')
    unwrap(await b.from('share_links').delete().eq('workspace_id', this.workspaceId).select(), 'Could not delete the share link')
    const objectsDeleted = await evidenceStore().deletePrefix(`${this.workspaceId}/`)
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
    localStorage.removeItem(tokenKey(this.workspaceId))
    const receipt = unwrap<Row>(
      await b
        .from('purge_receipts')
        .insert({
          workspace_id: this.workspaceId,
          workspace_label: raw.workspace.name,
          objects_deleted: objectsDeleted,
          rows_deleted: rowsDeleted,
        })
        .select()
        .single(),
      'Evidence was deleted, but the purge receipt could not be saved',
    )
    return { objectsDeleted, rowsDeleted, atUtc: utc(receipt.at_utc) }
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
