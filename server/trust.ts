import type { Provenance } from '../src/lib/provenance'

/**
 * How far a claimed "live" capture time may be from the moment the server receives the finished upload. A live capture
 * is saved within seconds; anything else is an import.
 */
export const LIVE_MAX_SKEW_MS = 10 * 60_000

export interface TokenFacts {
  /** The token verified against a configured production root and covers exactly this file. */
  verified: boolean
  /** genTime of the verified token. */
  genTimeUtc?: string
}

export interface Decision {
  provenance: Provenance
  /** For live captures this is the server's receive time; for imports it is the client's self-reported date. */
  capturedAtUtc: string
  flags: string[]
  /** Whether the verified token is stored, and for which purpose. */
  token: 'none' | 'capture' | 'import'
}

/**
 * Pure. Decides what the server will record, from what the client CLAIMED and what the server could check.
 *
 *  - A client can claim anything; only a token that the server verified earns `live_tsa`.
 *  - A "live" claim whose time is not current becomes `retro_manual` (self-reported) with a flag. Imported files
 *    can therefore never be recorded as live captures.
 *  - A live capture's time is the server's clock, not the device's.
 *  - Tokens that did not verify are dropped, never stored, and the item is flagged.
 */
export function decideProvenance(args: { claimed: Provenance; claimedCapturedAtUtc: string; nowUtc: string; tokenPresented: boolean; token: TokenFacts }): Decision {
  const now = Date.parse(args.nowUtc)
  const claimedAt = Date.parse(args.claimedCapturedAtUtc)
  const flags: string[] = []
  const tokenTimeOk = args.token.verified && args.token.genTimeUtc !== undefined && Math.abs(Date.parse(args.token.genTimeUtc) - now) <= LIVE_MAX_SKEW_MS
  const tokenUsable = args.token.verified && tokenTimeOk
  if (args.tokenPresented && !tokenUsable) flags.push('timestamp_not_verified')

  if (args.claimed === 'live_tsa' || args.claimed === 'live_chain') {
    if (!Number.isFinite(claimedAt) || Math.abs(claimedAt - now) > LIVE_MAX_SKEW_MS) {
      flags.push('claimed_live_not_current')
      return { provenance: 'retro_manual', capturedAtUtc: Number.isFinite(claimedAt) ? new Date(claimedAt).toISOString() : args.nowUtc, flags, token: tokenUsable ? 'import' : 'none' }
    }
    return { provenance: tokenUsable ? 'live_tsa' : 'live_chain', capturedAtUtc: args.nowUtc, flags, token: tokenUsable ? 'capture' : 'none' }
  }
  // Retroactive: the date stays what the tenant or the file said. A token only shows the file existed by its time.
  return { provenance: args.claimed, capturedAtUtc: Number.isFinite(claimedAt) ? new Date(claimedAt).toISOString() : args.nowUtc, flags, token: tokenUsable ? 'import' : 'none' }
}
