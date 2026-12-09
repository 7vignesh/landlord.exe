import type { AuditConfig, Claim } from '../audit/types'
import type { EvidenceKind } from '../audit/v2/types'
import type { ChainRow } from '../hash'
import type { Provenance, TokenValidation } from '../provenance'
import type { ShareEvent } from '../share'

/** What the UI works with. Both the demo and the Amplify backend produce these. */

export interface RoomView {
  id: string
  name: string
  sort: number
}

export interface TimestampView {
  tsaName: string
  tsaUrl?: string
  genTimeUtc: string
  /** True for seeded demo items: the token is not real. */
  simulated: boolean
  /** When the token was requested: at capture, when a file was imported, or later for a hash-chain item. */
  stampedFor?: 'capture' | 'import' | 'retry'
  /** For real (non-simulated) tokens: whether this server verified the token against the file and its production roots. Absent means not verified. */
  validation?: TokenValidation
  serialHex?: string
  tsrBase64?: string
}

export interface EvidenceView {
  id: string
  /** What the file is. Photos when absent (older rows and the demo). */
  kind?: EvidenceKind
  /** '' for documents, which belong to the tenancy rather than a room. */
  roomId: string
  phase: 'move_in' | 'move_out' | 'other'
  /** Included in landlord share links and exported bundles. Documents start private (false). */
  inPacket?: boolean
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
  timestamp?: TimestampView
  chain?: { seq: number; chainHash: string }
  /** A URL the browser can show, or '' when the file is not on this device. */
  imageUrl: string
}

export interface ClaimView extends Claim {
  moveOutItemId?: string
  /** An uploaded invoice or receipt document for this charge. */
  invoiceItemId?: string
  landlordNote?: string
}

export interface ShareView {
  /** The plaintext token, only known on the device that created the link. */
  token?: string
  events: ShareEvent[]
}

/** Move-in date may be unknown when a tenant starts from a deduction statement. */
export interface WorkspaceLease {
  startISO: string | null
  endISO: string
  depositCents: number
}

export type WorkspaceMode = 'protect' | 'dispute'

export interface WorkspaceView {
  id: string
  isDemo: boolean
  /** protect: documenting a tenancy from move-in; dispute: answering deductions already made. */
  mode: WorkspaceMode
  name: string
  addressLabel: string
  lease: WorkspaceLease
  config: AuditConfig
  rooms: RoomView[]
  evidence: EvidenceView[]
  claims: ClaimView[]
  share: ShareView
  disclaimer: string
  /** Where photo files are kept. Shown in the privacy panel. */
  storageLabel: string
}

/** What the server decided to record. A claimed live capture can come back as a different provenance. */
export interface SavedEvidence {
  id: string
  provenance: Provenance
  capturedAtUtc: string
  timestamped: boolean
}

export interface NewEvidence {
  kind?: EvidenceKind
  /** '' for documents. */
  roomId: string
  phase: 'move_in' | 'move_out' | 'other'
  inPacket?: boolean
  baselineItemId?: string
  bytes: Uint8Array
  mime: string
  sha256: string
  capturedAtUtc: string
  provenance: Provenance
  exifDateTimeOriginal?: string
  exifOffset?: string
  flags: string[]
  tags: string[]
  note: string
  timestamp?: { tsaName: string; tsaUrl: string; tsrBase64: string; genTimeUtc: string; serialHex?: string; stampedFor?: 'capture' | 'import' | 'retry' }
  chain?: ChainRow
}

export interface PurgeReceipt {
  objectsDeleted: number
  rowsDeleted: number
  atUtc: string
}

export interface WorkspaceRepository {
  readonly kind: 'demo' | 'backend'
  load(): Promise<WorkspaceView>
  /** The tip of the workspace's hash chain, for the Tier 1 fallback. */
  chainTip(): Promise<{ seq: number; chainHash: string } | undefined>
  /** Returns what the server recorded, which can differ from what was requested (see server/trust.ts). The demo returns nothing. */
  addEvidence(input: NewEvidence): Promise<SavedEvidence | void>
  updateEvidence(id: string, patch: { note?: string; tags?: string[]; inPacket?: boolean }): Promise<void>
  removeEvidence(id: string): Promise<void>
  saveClaim(claim: ClaimView): Promise<void>
  removeClaim(id: string): Promise<void>
  createShareLink(): Promise<{ token: string }>
  markNoticeSent(): Promise<void>
  /** Switches the current link off. The tenant can create a new one afterwards. */
  revokeShareLink(): Promise<void>
  purge(): Promise<PurgeReceipt>
  /** Fresh download links for every file (they expire within minutes). Demo: the in-browser URLs. */
  downloadUrls(): Promise<Record<string, string>>
  /** The workspace's complete hash chain, in order, for export and re-checking. */
  chainRows(): Promise<ChainRow[]>
  /** Records what an exported bundle was calculated from. No-op in the demo. */
  saveAuditRun(run: AuditRunRecord): Promise<void>
}

export interface AuditRunRecord {
  bundleId: string
  rulesVersion: string
  engineVersion: string
  input: unknown
  result: unknown
  inputSha256: string
  resultSha256: string
}
