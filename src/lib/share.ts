/** Landlord acknowledgement status, derived from the share-event log. Pure: `nowISO` is passed in. */

export type ShareEventKind = 'created' | 'notice_sent' | 'opened' | 'acknowledged' | 'revoked'

export interface ShareEvent {
  kind: ShareEventKind
  atUtc: string
}

/** Exact wording required when a landlord ignores the link. Do not edit without updating the tests. */
export const UNACKNOWLEDGED_LABEL = 'Unacknowledged — Notice Sent & Logged (UTC)'

export const DEFAULT_ACK_WINDOW_DAYS = 7

export type ShareStatusKind =
  | 'no_link'
  | 'link_created'
  | 'awaiting'
  | 'unacknowledged'
  | 'opened'
  | 'acknowledged'
  | 'revoked'

export interface ShareStatus {
  kind: ShareStatusKind
  label: string
  /** The UTC instant the status is based on (notice sent, opened, acknowledged or revoked). */
  atUtc?: string
}

function first(events: readonly ShareEvent[], kind: ShareEventKind): ShareEvent | undefined {
  return events.filter((e) => e.kind === kind).sort((a, b) => Date.parse(a.atUtc) - Date.parse(b.atUtc))[0]
}

export function deriveShareStatus(
  events: readonly ShareEvent[],
  nowISO: string,
  options: { windowDays?: number } = {},
): ShareStatus {
  const windowMs = (options.windowDays ?? DEFAULT_ACK_WINDOW_DAYS) * 86_400_000
  if (events.length === 0) return { kind: 'no_link', label: 'No landlord link yet' }

  const revoked = first(events, 'revoked')
  if (revoked) return { kind: 'revoked', label: 'Link revoked (UTC)', atUtc: revoked.atUtc }
  const acknowledged = first(events, 'acknowledged')
  if (acknowledged) return { kind: 'acknowledged', label: 'Acknowledged by landlord (UTC)', atUtc: acknowledged.atUtc }
  const opened = first(events, 'opened')
  if (opened) return { kind: 'opened', label: 'Opened by landlord, not yet acknowledged (UTC)', atUtc: opened.atUtc }

  const sent = first(events, 'notice_sent')
  if (!sent) return { kind: 'link_created', label: 'Link created. Notice not sent yet' }
  if (Date.parse(nowISO) - Date.parse(sent.atUtc) >= windowMs) {
    return { kind: 'unacknowledged', label: UNACKNOWLEDGED_LABEL, atUtc: sent.atUtc }
  }
  return { kind: 'awaiting', label: 'Notice sent & logged. Awaiting landlord (UTC)', atUtc: sent.atUtc }
}
