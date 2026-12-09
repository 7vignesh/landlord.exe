import type { Provenance } from '../src/lib/provenance'
import { exifToUtcIso, type ExifInfo } from '../src/lib/exif'

/**
 * EXIF provenance from the stored file, never from the request. Pure.
 *
 *  - `retro_exif` is kept only when the uploaded bytes contain a valid DateTimeOriginal; the date, offset and capture
 *    time then come from the file. A client-supplied EXIF value that differs is ignored and flagged.
 *  - With no valid EXIF date in the file, a `retro_exif` claim becomes `retro_manual`: the supplied date is kept as a
 *    date the tenant reported, and flagged `no_exif_date`.
 *  - Either way the date stays self-reported. EXIF is written by the device and anyone can edit it.
 */
export function decideExif(args: { provenance: Provenance; capturedAtUtc: string; claimedExif: ExifInfo; fileExif: ExifInfo; isPhoto?: boolean }): {
  provenance: Provenance
  capturedAtUtc: string
  exif: ExifInfo
  flags: string[]
} {
  // A manually dated photo: the flag says so whenever the stored file really has no EXIF date (documents have their own flag).
  if (args.provenance === 'retro_manual') return { provenance: 'retro_manual', capturedAtUtc: args.capturedAtUtc, exif: {}, flags: args.isPhoto !== false && !args.fileExif.dateTimeOriginal ? ['no_exif_date'] : [] }
  if (args.provenance !== 'retro_exif') return { provenance: args.provenance, capturedAtUtc: args.capturedAtUtc, exif: {}, flags: [] }
  const file = args.fileExif
  if (!file.dateTimeOriginal) return { provenance: 'retro_manual', capturedAtUtc: args.capturedAtUtc, exif: {}, flags: ['no_exif_date'] }
  const flags: string[] = []
  const claimed = args.claimedExif.dateTimeOriginal?.replace(' ', 'T').replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')
  if (claimed && claimed.slice(0, 19) !== file.dateTimeOriginal) flags.push('exif_claim_differs_from_file')
  if (!file.offset) flags.push('offset_unknown')
  return { provenance: 'retro_exif', capturedAtUtc: exifToUtcIso(file.dateTimeOriginal, file.offset), exif: file, flags }
}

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
