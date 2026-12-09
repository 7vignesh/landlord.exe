import type { TokenValidation } from './provenance'
import { DEFAULT_AUDIT_CONFIG } from './audit/config'
import type { AuditConfig, ClaimCategory } from './audit/types'
import type { EvidenceKind } from './audit/v2/types'
import type { Provenance } from './provenance'
import type { ClaimView, EvidenceView, WorkspaceView } from './repo/types'
import type { ShareEvent, ShareStatus } from './share'

/**
 * What `GET /api/share/:token` returns to a landlord: a read-only copy of one property's packet.
 * It never carries owner ids, storage keys or the share token hash.
 */
export interface ShareSnapshot {
  workspace: { name: string; addressLabel: string; mode: 'protect' | 'dispute'; leaseStart: string | null; leaseEnd: string; depositCents: number }
  rooms: { id: string; name: string; sort: number }[]
  evidence: {
    id: string
    kind: EvidenceKind
    roomId: string
    phase: 'move_in' | 'move_out' | 'other'
    baselineItemId?: string
    sha256: string
    bytes: number
    mime: string
    capturedAtUtc: string
    provenance: Provenance
    exifDateTimeOriginal?: string
    exifOffset?: string
    flags: string[]
    tags: string[]
    note: string
    timestamp?: { tsaName: string; tsaUrl: string; genTimeUtc: string; stampedFor: 'capture' | 'import' | 'retry'; validation: TokenValidation }
    chain?: { seq: number; chainHash: string }
    /** Presigned GET URL, valid for a few minutes. */
    imageUrl: string
  }[]
  claims: {
    id: string
    description: string
    category: ClaimCategory
    amountCents: number
    defectTag?: string
    roomId?: string
    baselineItemId?: string
    moveOutItemId?: string
    invoice?: { ref?: string; totalCents?: number }
    invoiceItemId?: string
    ageAtMoveInMonths: number
  }[]
  /** Events logged before this visit. */
  events: ShareEvent[]
  /** The acknowledgement status as it stood when the landlord opened the link. */
  statusAtOpen: ShareStatus
  acknowledged: boolean
  /** SHA-256 of the canonical packet content (everything except links and visit data). Acknowledging binds to it. */
  snapshotSha256: string
  expiresAtUtc: string
  urlTtlSeconds: number
}

export function snapshotToView(s: ShareSnapshot, config: AuditConfig = DEFAULT_AUDIT_CONFIG): WorkspaceView {
  return {
    id: 'shared',
    isDemo: false,
    mode: s.workspace.mode,
    name: s.workspace.name,
    addressLabel: s.workspace.addressLabel,
    lease: { startISO: s.workspace.leaseStart, endISO: s.workspace.leaseEnd, depositCents: s.workspace.depositCents },
    config,
    rooms: s.rooms,
    evidence: s.evidence.map(
      (e): EvidenceView => ({ ...e, inPacket: true, timestamp: e.timestamp ? { ...e.timestamp, simulated: false } : undefined }),
    ),
    claims: s.claims.map((c): ClaimView => ({ ...c })),
    share: { events: s.events },
    disclaimer: 'Shared by the tenant for review. Not legal advice. Deposit rules vary by jurisdiction.',
    storageLabel: 'Photos are served through signed links that expire within minutes.',
  }
}
