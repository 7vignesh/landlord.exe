/**
 * Sharing record, derived from the share-event log. Pure: `nowISO` is passed in.
 *
 * What each event proves, and what it does not:
 *  - created:      the tenant made a read-only link.
 *  - notice_sent:  the tenant pressed "I shared this link". Self-reported; nothing shows how, to whom, or that it arrived.
 *  - opened:       someone loaded the link. The visitor is not identified (it could be a mail scanner or a forwarded copy).
 *  - acknowledged: someone pressed "Acknowledge" on the page. Identity is not verified.
 *  - revoked:      the tenant switched the link off.
 * Event kind names are stored in the database and stay as they are; only the wording shown to people changes.
 */

export type ShareEventKind = 'created' | 'notice_sent' | 'opened' | 'acknowledged' | 'revoked'

export interface ShareEvent {
  kind: ShareEventKind
  atUtc: string
  /** For `acknowledged`: SHA-256 of the packet snapshot that was on screen. */
  snapshotSha256?: string
}

/** Shown when the link was shared, the window passed, and nobody opened or acknowledged it. */
export const UNACKNOWLEDGED_LABEL = 'No acknowledgement recorded. Link shared by tenant (self-logged, UTC)'

export const SHARE_LABELS = {
  no_link: 'No share link yet',
  link_created: 'Link created. Not yet shared',
  awaiting: 'Link shared by tenant (self-logged, UTC). No access recorded yet',
  unacknowledged: UNACKNOWLEDGED_LABEL,
  opened: 'Link opened (visitor not identified) (UTC)',
  acknowledged: 'Receipt acknowledged through the link (identity not verified) (UTC)',
  revoked: 'Link revoked (UTC)',
} as const

/** One line the UI shows under the status so nobody reads more into it than it says. */
export const SHARE_CAVEAT =
  'This record shows what happened to the link. It does not show who opened it, or that a message reached anyone.'

export const DEFAULT_ACK_WINDOW_DAYS = 7

export type ShareStatusKind = keyof typeof SHARE_LABELS

export interface ShareStatus {
  kind: ShareStatusKind
  label: string
  /** The UTC instant the status is based on (shared, opened, acknowledged or revoked). */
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
  if (events.length === 0) return { kind: 'no_link', label: SHARE_LABELS.no_link }

  const revoked = first(events, 'revoked')
  if (revoked) return { kind: 'revoked', label: SHARE_LABELS.revoked, atUtc: revoked.atUtc }
  const acknowledged = first(events, 'acknowledged')
  if (acknowledged) return { kind: 'acknowledged', label: SHARE_LABELS.acknowledged, atUtc: acknowledged.atUtc }
  const opened = first(events, 'opened')
  if (opened) return { kind: 'opened', label: SHARE_LABELS.opened, atUtc: opened.atUtc }

  const sent = first(events, 'notice_sent')
  if (!sent) return { kind: 'link_created', label: SHARE_LABELS.link_created }
  if (Date.parse(nowISO) - Date.parse(sent.atUtc) >= windowMs) {
    return { kind: 'unacknowledged', label: SHARE_LABELS.unacknowledged, atUtc: sent.atUtc }
  }
  return { kind: 'awaiting', label: SHARE_LABELS.awaiting, atUtc: sent.atUtc }
}
