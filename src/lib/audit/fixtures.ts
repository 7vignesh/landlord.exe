import type { AuditInput, BaselineItem, Claim, Lease } from './types'

/** 24 whole months, 2400.00 deposit. Shared by the audit tests. */
export const LEASE: Lease = { startISO: '2023-09-01', endISO: '2025-09-01', depositCents: 240000 }

export const BASELINE: BaselineItem[] = [
  { id: 'mi-kitchen-1', roomId: 'kitchen', tags: ['countertop-burn'], note: 'Burn mark by the stove', provenance: 'live_tsa' },
  { id: 'mi-living-1', roomId: 'living', tags: ['Wall-Scuff', 'nail-holes'], provenance: 'live_chain' },
  { id: 'mi-bath-1', roomId: 'bath', tags: ['grout-stain'], provenance: 'retro_exif' },
  { id: 'mi-bed-1', roomId: 'bed', tags: [], provenance: 'live_tsa' },
]

export function claim(overrides: Partial<Claim> & Pick<Claim, 'id'>): Claim {
  return {
    description: `Claim ${overrides.id}`,
    category: 'repair',
    amountCents: 10000,
    ...overrides,
  }
}

export function input(claims: Claim[], overrides: Partial<AuditInput> = {}): AuditInput {
  return { lease: LEASE, baseline: BASELINE, claims, ...overrides }
}
