import { describe, expect, it } from 'vitest'
import { runAudit } from '../audit'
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

  it('produces every audit outcome once with the expected figures', () => {
    const result = runAudit(demoAuditInput(ws))
    expect(result.tenancyMonths).toBe(24)
    expect(Object.fromEntries(result.claims.map((c) => [c.claimId, [c.outcome, c.allowedCents]]))).toEqual({
      'claim-paint': ['disputed_unitemized', 0],
      'claim-blinds': ['disputed_wear_and_tear', 0],
      'claim-counter': ['disputed_preexisting', 0],
      'claim-flooring': ['approved_reduced', 900_000],
      'claim-cleaning': ['disputed_unitemized', 0],
      'claim-towel-rail': ['approved', 255_000],
    })
    expect(result.totals).toMatchObject({
      depositCents: 12_000_000,
      claimedCents: 5_565_000,
      allowedCents: 1_155_000,
      disputedCents: 4_410_000,
      pendingItemizationCents: 2_550_000,
      refundDueCents: 10_845_000,
    })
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
