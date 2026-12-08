import { describe, expect, it } from 'vitest'
import { UNACKNOWLEDGED_LABEL, deriveShareStatus, type ShareEvent } from './share'

const created: ShareEvent = { kind: 'created', atUtc: '2025-09-02T08:55:00.000Z' }
const sent: ShareEvent = { kind: 'notice_sent', atUtc: '2025-09-02T09:00:00.000Z' }

describe('deriveShareStatus', () => {
  it('uses the exact required wording when the notice was sent and the window passed with no reply', () => {
    const status = deriveShareStatus([created, sent], '2025-09-10T09:00:00.000Z')
    expect(status.kind).toBe('unacknowledged')
    expect(status.label).toBe('Unacknowledged — Notice Sent & Logged (UTC)')
    expect(UNACKNOWLEDGED_LABEL).toBe('Unacknowledged — Notice Sent & Logged (UTC)')
    expect(status.atUtc).toBe(sent.atUtc)
  })

  it('switches exactly at the end of the 7-day window', () => {
    expect(deriveShareStatus([created, sent], '2025-09-09T08:59:59.000Z').kind).toBe('awaiting')
    expect(deriveShareStatus([created, sent], '2025-09-09T09:00:00.000Z').kind).toBe('unacknowledged')
  })

  it('honours a custom window', () => {
    expect(deriveShareStatus([created, sent], '2025-09-04T09:00:00.000Z', { windowDays: 2 }).kind).toBe('unacknowledged')
  })

  it('reports no link, and a link whose notice has not been sent', () => {
    expect(deriveShareStatus([], '2025-09-10T00:00:00.000Z').kind).toBe('no_link')
    expect(deriveShareStatus([created], '2025-09-10T00:00:00.000Z').kind).toBe('link_created')
  })

  it('stops being unacknowledged once the landlord opens or acknowledges', () => {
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
})
