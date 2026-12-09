import { describe, expect, it } from 'vitest'
import { runAudit } from '../audit'
import { assessmentInputFrom, runAssessment } from '../audit/v2'
import { sha256HexOfText } from '../hash'
import { PROVENANCE_LABELS, isRetroactive } from '../provenance'
import { DEMO_ASSETS } from './assets.generated'
import { DEMO_WORKSPACE_NAME, demoAuditInput, getDemoWorkspace } from './seed'

// The raw bytes of every demo image, read through Vite so no Node typings are needed.
const files = import.meta.glob('../../../public/demo/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('demo workspace seed', () => {
  const ws = getDemoWorkspace()

  it('has the exact workspace name from the brief', () => {
    expect(ws.name).toBe('Unit 4B — Move-Out Checkout Simulation')
    expect(DEMO_WORKSPACE_NAME).toBe(ws.name)
    expect(ws.isDemo).toBe(true)
  })

  it('records the SHA-256 of every image file correctly', async () => {
    expect(Object.keys(files).length).toBe(Object.keys(DEMO_ASSETS).length)
    for (const item of ws.evidence) {
      const path = Object.keys(files).find((p) => p.endsWith(item.imageUrl))
      expect(path, `file for ${item.id}`).toBeDefined()
      expect(await sha256HexOfText(files[path!])).toBe(item.sha256)
    }
  })

  it('has references that all resolve', () => {
    const itemIds = new Set(ws.evidence.map((e) => e.id))
    const roomIds = new Set(ws.rooms.map((r) => r.id))
    for (const item of ws.evidence) {
      expect(roomIds.has(item.roomId)).toBe(true)
      if (item.phase === 'move_out') {
        expect(item.baselineItemId).toBeDefined()
        expect(ws.evidence.find((e) => e.id === item.baselineItemId)?.phase).toBe('move_in')
        expect(ws.evidence.find((e) => e.id === item.baselineItemId)?.roomId).toBe(item.roomId)
      } else {
        expect(item.baselineItemId).toBeUndefined()
      }
    }
    for (const claim of ws.claims) {
      if (claim.baselineItemId) expect(itemIds.has(claim.baselineItemId)).toBe(true)
      if (claim.moveOutItemId) expect(itemIds.has(claim.moveOutItemId)).toBe(true)
      if (claim.roomId) expect(roomIds.has(claim.roomId)).toBe(true)
    }
  })

  it('covers all four move-in rooms and has a before/after pair for each', () => {
    for (const room of ws.rooms) {
      const inItems = ws.evidence.filter((e) => e.roomId === room.id && e.phase === 'move_in')
      const outItems = ws.evidence.filter((e) => e.roomId === room.id && e.phase === 'move_out')
      expect(inItems.length).toBeGreaterThanOrEqual(1)
      expect(outItems.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('keeps Tier 1 and Tier 2 evidence distinct', () => {
    const retro = ws.evidence.filter((e) => isRetroactive(e.provenance))
    const live = ws.evidence.filter((e) => !isRetroactive(e.provenance))
    expect(retro.length).toBeGreaterThanOrEqual(1)
    expect(live.length).toBeGreaterThanOrEqual(1)
    for (const item of retro) {
      expect(PROVENANCE_LABELS[item.provenance]).toMatch(/^Retroactive \/ Self-Reported/)
      expect(item.simulatedTimestamp).toBeUndefined() // never presented as independently timestamped
      expect(item.exifDateTimeOriginal).toBeDefined()
    }
    for (const item of live) {
      expect(PROVENANCE_LABELS[item.provenance]).toMatch(/^Live Capture/)
      expect(item.exifDateTimeOriginal).toBeUndefined()
      if (item.provenance === 'live_tsa') expect(item.simulatedTimestamp?.simulated).toBe(true)
    }
  })

  it('produces every assessment status with the expected figures and a refund range', () => {
    const result = runAssessment(assessmentInputFrom(ws))
    expect(result.tenancyMonths).toBe(24)
    expect(Object.fromEntries(result.claims.map((c) => [c.claimId, [c.status, c.supportedCents, c.pendingCents]]))).toEqual({
      'claim-paint': ['documentation_pending', 0, 600_000],
      'claim-blinds': ['not_supported_by_age_assumption', 0, 0],
      'claim-counter': ['contradicted_by_move_in_evidence', 0, 0],
      'claim-flooring': ['documented', 900_000, 0],
      'claim-cleaning': ['documentation_pending', 0, 750_000],
      'claim-towel-rail': ['documented', 255_000, 0],
    })
    expect(result.totals).toEqual({
      depositCents: 12_000_000,
      claimedCents: 5_565_000,
      supportedCents: 1_155_000,
      pendingCents: 1_350_000,
      contestedCents: 3_060_000,
      refundIfPendingAllowedCents: 9_495_000,
      refundIfOnlyDocumentedCents: 10_845_000,
    })
  })

  it('v1 (frozen) still gives its original figures for the same demo', () => {
    const result = runAudit(demoAuditInput(ws))
    expect(result.totals.refundDueCents).toBe(10_845_000)
    expect(result.totals.pendingItemizationCents).toBe(2_550_000)
  })
  it('returns an independent copy each time', () => {
    const a = getDemoWorkspace()
    const b = getDemoWorkspace()
    a.claims[0].amountCents = 1
    a.evidence.pop()
    expect(b.claims[0].amountCents).toBe(1_800_000)
    expect(b.evidence.length).toBe(8)
    expect(getDemoWorkspace().claims[0].amountCents).toBe(1_800_000)
  })
})
