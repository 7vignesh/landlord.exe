import { exifToUtcIso, evaluateRetroFlags, type ExifInfo } from './exif'
import { nextChainRow, sha256Hex, type ChainRow } from './hash'
import type { Provenance } from './provenance'
import { requestTimestamp, type TimestampReceipt } from './tsa/client'

/** Tier 1: a photo taken in the app. SHA-256, then an RFC 3161 token, else the labelled hash-chain fallback. */
export interface LiveCaptureResult {
  sha256: string
  capturedAtUtc: string
  /** What the browser prepared. After saving, saveLiveCapture replaces it with what the server actually recorded. */
  provenance: Provenance
  receipt?: TimestampReceipt
  chain?: ChainRow
  /** Why the TSA path was not used, for the UI to explain. */
  fallbackReason?: string
}

export interface LiveCaptureDeps {
  now?: () => Date
  /** The workspace's current chain tip, needed only for the fallback. */
  chainTip?: { seq: number; chainHash: string }
  requestTs?: typeof requestTimestamp
}

export async function prepareLiveCapture(bytes: Uint8Array, deps: LiveCaptureDeps = {}): Promise<LiveCaptureResult> {
  const capturedAtUtc = (deps.now ?? (() => new Date()))().toISOString()
  const sha256 = await sha256Hex(bytes)
  const attempt = await (deps.requestTs ?? requestTimestamp)(sha256)
  if (attempt.ok) {
    return { sha256, capturedAtUtc, provenance: 'live_tsa', receipt: attempt.receipt }
  }
  const chain = await nextChainRow(deps.chainTip, sha256, capturedAtUtc)
  return {
    sha256,
    capturedAtUtc,
    provenance: 'live_chain',
    chain,
    fallbackReason: attempt.errors.join('; ') || 'time authority unreachable',
  }
}

/** Tier 2: a photo imported after the fact. Its date is self-reported and is never described as timestamped. */
export interface RetroImportResult {
  sha256: string
  provenance: 'retro_exif' | 'retro_manual'
  capturedAtUtc: string
  exifDateTimeOriginal?: string
  exifOffset?: string
  flags: string[]
}

export type RetroImportOutcome =
  | { ok: true; item: RetroImportResult }
  | { ok: false; needsManualDate: true; sha256: string }

export async function prepareRetroImport(args: {
  bytes: Uint8Array
  exif: ExifInfo
  /** Date typed by the tenant when the file has no EXIF date, `YYYY-MM-DD`. */
  manualDate?: string
  leaseStartISO: string | null
  nowISO: string
}): Promise<RetroImportOutcome> {
  const sha256 = await sha256Hex(args.bytes)
  const { exif } = args
  let provenance: RetroImportResult['provenance']
  let capturedAtUtc: string
  if (exif.dateTimeOriginal) {
    provenance = 'retro_exif'
    capturedAtUtc = exifToUtcIso(exif.dateTimeOriginal, exif.offset)
  } else if (args.manualDate && /^\d{4}-\d{2}-\d{2}$/.test(args.manualDate)) {
    provenance = 'retro_manual'
    capturedAtUtc = `${args.manualDate}T12:00:00.000Z`
  } else {
    return { ok: false, needsManualDate: true, sha256 }
  }
  const flags = evaluateRetroFlags({
    hasExifDate: provenance === 'retro_exif',
    hasOffset: Boolean(exif.offset),
    capturedAtUtc,
    leaseStartISO: args.leaseStartISO,
    nowISO: args.nowISO,
  })
  return {
    ok: true,
    item: {
      sha256,
      provenance,
      capturedAtUtc,
      exifDateTimeOriginal: exif.dateTimeOriginal,
      exifOffset: exif.offset,
      flags,
    },
  }
}

/** Re-check that a stored photo still matches its recorded hash. */
export async function verifyFileHash(bytes: Uint8Array, expectedSha256: string): Promise<boolean> {
  return (await sha256Hex(bytes)) === expectedSha256
}

