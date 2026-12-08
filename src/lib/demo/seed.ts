import { DEFAULT_AUDIT_CONFIG } from '../audit/config'
import type { AuditConfig, AuditInput, BaselineItem, Claim, Lease } from '../audit/types'
import type { Provenance } from '../provenance'
import { DEMO_ASSETS, type DemoAssetKey } from './assets.generated'

/**
 * Static, in-browser demo workspace. It is never written to PostgreSQL, so it needs no public
 * table or anonymous grant, and it is reachable with no login. The photos are illustrations,
 * and the "timestamp tokens" on seeded items are simulated and labelled as such.
 *
 * All money is in paise (1/100 rupee), as integers.
 */
export const DEMO_WORKSPACE_ID = 'demo-unit-4b'
export const DEMO_WORKSPACE_NAME = 'Unit 4B — Move-Out Checkout Simulation'
export const DEMO_SHARE_TOKEN = 'demo'
export const DEMO_DISCLAIMER =
  'This is a simulation with illustrative images and sample data. Timestamp tokens on the seeded photos are simulated. The audit is arithmetic over the evidence, not legal advice.'

export interface DemoRoom {
  id: string
  name: string
  sort: number
}

export interface DemoEvidenceItem {
  id: string
  roomId: string
  phase: 'move_in' | 'move_out'
  /** Move-out items point at the move-in photo they were matched to. */
  baselineItemId?: string
  imageUrl: string
  sha256: string
  bytes: number
  mime: string
  capturedAtUtc: string
  provenance: Provenance
  /** Tier 2 only: the date read from the photo's EXIF, as written (no zone). */
  exifDateTimeOriginal?: string
  /** Tier 1 `live_tsa` only. Always simulated on seeded items. */
  simulatedTimestamp?: { tsaName: string; genTimeUtc: string; simulated: true }
  tags: string[]
  note: string
  flags: string[]
}

export interface DemoClaim extends Claim {
  moveOutItemId?: string
  /** What the landlord wrote, to give context in the UI. */
  landlordNote: string
}

export interface ShareEventSeed {
  kind: 'created' | 'notice_sent' | 'opened' | 'acknowledged' | 'revoked'
  atUtc: string
}

export interface DemoWorkspace {
  isDemo: true
  id: string
  name: string
  addressLabel: string
  lease: Lease
  config: AuditConfig
  rooms: DemoRoom[]
  evidence: DemoEvidenceItem[]
  claims: DemoClaim[]
  share: { token: string; events: ShareEventSeed[] }
  disclaimer: string
}

function asset(key: DemoAssetKey) {
  const a = DEMO_ASSETS[key]
  return { imageUrl: a.file, sha256: a.sha256, bytes: a.bytes, mime: 'image/svg+xml' }
}

const SEED: DemoWorkspace = {
  isDemo: true,
  id: DEMO_WORKSPACE_ID,
  name: DEMO_WORKSPACE_NAME,
  addressLabel: 'Unit 4B, Example Court, 2BHK (sample address)',
  // Tenancy of exactly 24 whole months. Deposit ₹1,20,000.
  lease: { startISO: '2023-09-01', endISO: '2025-09-01', depositCents: 12_000_000 },
  // Charges of ₹1,000 or more need an itemized invoice.
  config: { ...DEFAULT_AUDIT_CONFIG, itemizationThresholdCents: 100_000 },
  rooms: [
    { id: 'living', name: 'Living Room', sort: 1 },
    { id: 'kitchen', name: 'Kitchen', sort: 2 },
    { id: 'bedroom', name: 'Bedroom', sort: 3 },
    { id: 'bathroom', name: 'Bathroom', sort: 4 },
  ],
  evidence: [
    // ---- Move-in baseline. Mixed on purpose: Tier 1 with a token, Tier 1 hash-chain, Tier 2 EXIF.
    {
      id: 'mi-living-1',
      roomId: 'living',
      phase: 'move_in',
      ...asset('living-move-in'),
      capturedAtUtc: '2023-09-01T10:12:04.000Z',
      provenance: 'live_chain', // the TSA was unreachable that day, so the fallback was used
      tags: ['wall-scuff', 'nail-holes'],
      note: 'Scuff above the sofa and two nail holes on the left wall.',
      flags: [],
    },
    {
      id: 'mi-kitchen-1',
      roomId: 'kitchen',
      phase: 'move_in',
      ...asset('kitchen-move-in'),
      capturedAtUtc: '2023-09-01T10:31:47.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2023-09-01T10:31:48Z', simulated: true },
      tags: ['countertop-burn'],
      note: 'Burn mark on the countertop beside the stove.',
      flags: [],
    },
    {
      id: 'mi-bedroom-1',
      roomId: 'bedroom',
      phase: 'move_in',
      ...asset('bedroom-move-in'),
      capturedAtUtc: '2023-09-01T10:48:20.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2023-09-01T10:48:21Z', simulated: true },
      tags: ['aged-blinds'],
      note: 'Blinds already yellowed. The landlord said they were about 3 years old.',
      flags: [],
    },
    {
      id: 'mi-bathroom-1',
      roomId: 'bathroom',
      phase: 'move_in',
      ...asset('bathroom-move-in'),
      capturedAtUtc: '2023-09-02T18:20:11.000Z',
      provenance: 'retro_exif', // imported later from the camera roll: Tier 2, self-reported
      exifDateTimeOriginal: '2023-09-02T18:20:11',
      tags: ['grout-stain'],
      note: 'Grout staining along the tub. Photo taken the day after move-in.',
      flags: [],
    },
    // ---- Move-out photos, matched to the baseline angle. All Tier 1.
    {
      id: 'mo-living-1',
      roomId: 'living',
      phase: 'move_out',
      baselineItemId: 'mi-living-1',
      ...asset('living-move-out'),
      capturedAtUtc: '2025-09-01T09:05:30.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2025-09-01T09:05:31Z', simulated: true },
      tags: [],
      note: 'Same wall at checkout.',
      flags: [],
    },
    {
      id: 'mo-kitchen-1',
      roomId: 'kitchen',
      phase: 'move_out',
      baselineItemId: 'mi-kitchen-1',
      ...asset('kitchen-move-out'),
      capturedAtUtc: '2025-09-01T09:14:02.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2025-09-01T09:14:03Z', simulated: true },
      tags: [],
      note: 'Same countertop at checkout.',
      flags: [],
    },
    {
      id: 'mo-bedroom-1',
      roomId: 'bedroom',
      phase: 'move_out',
      baselineItemId: 'mi-bedroom-1',
      ...asset('bedroom-move-out'),
      capturedAtUtc: '2025-09-01T09:22:45.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2025-09-01T09:22:46Z', simulated: true },
      tags: [],
      note: 'Same window at checkout. One slat is bent.',
      flags: [],
    },
    {
      id: 'mo-bathroom-1',
      roomId: 'bathroom',
      phase: 'move_out',
      baselineItemId: 'mi-bathroom-1',
      ...asset('bathroom-move-out'),
      capturedAtUtc: '2025-09-01T09:31:10.000Z',
      provenance: 'live_tsa',
      simulatedTimestamp: { tsaName: 'Demo TSA (simulated)', genTimeUtc: '2025-09-01T09:31:11Z', simulated: true },
      tags: [],
      note: 'Same tub at checkout. The towel rail came off the wall.',
      flags: [],
    },
  ],
  // One claim for every audit outcome. Amounts are in paise.
  claims: [
    {
      id: 'claim-paint',
      description: 'Repainting living room and bedroom',
      category: 'painting',
      amountCents: 1_800_000, // ₹18,000, no invoice attached
      landlordNote: 'Repainting after move-out. No invoice attached.',
      moveOutItemId: 'mo-living-1',
    },
    {
      id: 'claim-blinds',
      description: 'Replace bedroom blinds',
      category: 'blinds',
      amountCents: 960_000, // ₹9,600
      ageAtMoveInMonths: 40, // about 3 years old when the tenancy began, per the move-in note
      invoice: { ref: 'BLN-889', totalCents: 960_000 },
      landlordNote: 'Blinds damaged, replacing with new.',
      moveOutItemId: 'mo-bedroom-1',
    },
    {
      id: 'claim-counter',
      description: 'Kitchen countertop burn repair',
      category: 'repair',
      amountCents: 540_000, // ₹5,400
      defectTag: 'countertop-burn',
      baselineItemId: 'mi-kitchen-1',
      invoice: { ref: 'KIT-310', totalCents: 540_000 },
      landlordNote: 'Burn mark on the kitchen countertop.',
      moveOutItemId: 'mo-kitchen-1',
    },
    {
      id: 'claim-flooring',
      description: 'Replace damaged bedroom laminate section',
      category: 'flooring',
      amountCents: 1_260_000, // ₹12,600
      roomId: 'bedroom',
      invoice: { ref: 'FLR-52', totalCents: 1_260_000 },
      landlordNote: 'Laminate planks lifted near the window.',
    },
    {
      id: 'claim-cleaning',
      description: 'Deep cleaning',
      category: 'cleaning',
      amountCents: 750_000, // ₹7,500, no invoice attached
      landlordNote: 'Deep clean of the whole unit. No invoice attached.',
    },
    {
      id: 'claim-towel-rail',
      description: 'Reattach and replace towel rail',
      category: 'repair',
      amountCents: 255_000, // ₹2,550
      roomId: 'bathroom',
      invoice: { ref: 'PLB-204', totalCents: 255_000 },
      landlordNote: 'Towel rail pulled off the wall.',
      moveOutItemId: 'mo-bathroom-1',
    },
  ],
  // The landlord was sent the share link two days after move-out and has not opened it.
  share: {
    token: DEMO_SHARE_TOKEN,
    events: [
      { kind: 'created', atUtc: '2025-09-02T08:55:00.000Z' },
      { kind: 'notice_sent', atUtc: '2025-09-02T09:00:00.000Z' },
    ],
  },
  disclaimer: DEMO_DISCLAIMER,
}

/** A fresh deep copy on every call, so one visit's edits can never leak into another's. */
export function getDemoWorkspace(): DemoWorkspace {
  return structuredClone(SEED)
}

export function demoBaseline(workspace: Pick<DemoWorkspace, 'evidence'>): BaselineItem[] {
  return workspace.evidence
    .filter((e) => e.phase === 'move_in')
    .map((e) => ({ id: e.id, roomId: e.roomId, tags: e.tags, note: e.note, provenance: e.provenance }))
}

export function demoAuditInput(workspace: DemoWorkspace): AuditInput {
  return { lease: workspace.lease, baseline: demoBaseline(workspace), claims: workspace.claims, config: workspace.config }
}
