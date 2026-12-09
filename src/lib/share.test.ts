import { describe, expect, it } from 'vitest'
import { SHARE_LABELS, UNACKNOWLEDGED_LABEL, deriveShareStatus, type ShareEvent } from './share'

const created: ShareEvent = { kind: 'created', atUtc: '2025-09-02T08:55:00.000Z' }
const sent: ShareEvent = { kind: 'notice_sent', atUtc: '2025-09-02T09:00:00.000Z' }

describe('deriveShareStatus', () => {
  it('reports no acknowledgement, not a delivery, when the window passes with no access', () => {
    const status = deriveShareStatus([created, sent], '2025-09-10T09:00:00.000Z')
    expect(status.kind).toBe('unacknowledged')
    expect(status.label).toBe('No acknowledgement recorded. Link shared by tenant (self-logged, UTC)')
    expect(UNACKNOWLEDGED_LABEL).toBe(status.label)
    expect(status.atUtc).toBe(sent.atUtc)
  })

  it('switches exactly at the end of the 7-day window', () => {
    expect(deriveShareStatus([created, sent], '2025-09-09T08:59:59.000Z').kind).toBe('awaiting')
    expect(deriveShareStatus([created, sent], '2025-09-09T09:00:00.000Z').kind).toBe('unacknowledged')
  })

  it('honours a custom window', () => {
    expect(deriveShareStatus([created, sent], '2025-09-04T09:00:00.000Z', { windowDays: 2 }).kind).toBe('unacknowledged')
  })

  it('reports no link, and a link that was created but not yet shared', () => {
    expect(deriveShareStatus([], '2025-09-10T00:00:00.000Z').kind).toBe('no_link')
    expect(deriveShareStatus([created], '2025-09-10T00:00:00.000Z').kind).toBe('link_created')
  })

  it('stops being unacknowledged once the link is opened or acknowledged', () => {
    const opened: ShareEvent = { kind: 'opened', atUtc: '2025-09-12T10:00:00.000Z' }
    const ack: ShareEvent = { kind: 'acknowledged', atUtc: '2025-09-13T10:00:00.000Z' }
    expect(deriveShareStatus([created, sent, opened], '2025-09-20T00:00:00.000Z').kind).toBe('opened')
    expect(deriveShareStatus([created, sent, opened, ack], '2025-09-20T00:00:00.000Z').kind).toBe('acknowledged')
  })

  it('lets a revoked link win', () => {
    const revoked: ShareEvent = { kind: 'revoked', atUtc: '2025-09-05T00:00:00.000Z' }
    expect(deriveShareStatus([created, sent, revoked], '2025-09-20T00:00:00.000Z').kind).toBe('revoked')
  })

  it('does not depend on the order of events', () => {
    expect(deriveShareStatus([sent, created], '2025-09-10T09:00:00.000Z')).toEqual(deriveShareStatus([created, sent], '2025-09-10T09:00:00.000Z'))
  })

  it('never claims delivery, receipt by a person, or a verified identity', () => {
    for (const label of Object.values(SHARE_LABELS)) {
      expect(label).not.toMatch(/deliver|notice sent|by landlord|received by|verified by/i)
    }
  })
})
