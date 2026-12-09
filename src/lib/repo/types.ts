import type { AuditConfig, Claim, Lease } from '../audit/types'
import type { EvidenceKind } from '../audit/v2/types'
import type { ChainRow } from '../hash'
import type { Provenance } from '../provenance'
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
  serialHex?: string
  tsrBase64?: string
}

export interface EvidenceView {
  id: string
  /** What the file is. Photos when absent (older rows and the demo). */
  kind?: EvidenceKind
  roomId: string
  phase: 'move_in' | 'move_out'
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
  landlordNote?: string
}

export interface ShareView {
  /** The plaintext token, only known on the device that created the link. */
  token?: string
  events: ShareEvent[]
}

export interface WorkspaceView {
  id: string
  isDemo: boolean
  name: string
  addressLabel: string
  lease: Lease
  config: AuditConfig
  rooms: RoomView[]
  evidence: EvidenceView[]
  claims: ClaimView[]
  share: ShareView
  disclaimer: string
  /** Where photo files are kept. Shown in the privacy panel. */
  storageLabel: string
}

export interface NewEvidence {
  roomId: string
  phase: 'move_in' | 'move_out'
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
  timestamp?: { tsaName: string; tsaUrl: string; tsrBase64: string; genTimeUtc: string; serialHex?: string }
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
  addEvidence(input: NewEvidence): Promise<void>
  updateEvidence(id: string, patch: { note?: string; tags?: string[] }): Promise<void>
  removeEvidence(id: string): Promise<void>
  saveClaim(claim: ClaimView): Promise<void>
  removeClaim(id: string): Promise<void>
  createShareLink(): Promise<{ token: string }>
  markNoticeSent(): Promise<void>
  /** Switches the current link off. The tenant can create a new one afterwards. */
  revokeShareLink(): Promise<void>
  purge(): Promise<PurgeReceipt>
}
