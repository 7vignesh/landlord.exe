import exifr from 'exifr'
import { readFileBytes } from './files'

export interface ExifInfo {
  /** `DateTimeOriginal` as written by the camera: wall-clock `YYYY-MM-DDTHH:mm:ss`, no zone. */
  dateTimeOriginal?: string
  /** `OffsetTimeOriginal`, for example `+05:30`, when the camera wrote it. */
  offset?: string
}

/** "2023:09:02 18:20:11" -> "2023-09-02T18:20:11". Anything else (including all-zero dates) -> undefined. */
export function parseExifDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim())
  if (!m) return undefined
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number)
  if (y < 1990 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
}

function parseOffset(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^[+-]\d{2}:\d{2}$/.test(raw.trim()) ? raw.trim() : undefined
}

/** Wall-clock EXIF time plus its offset to a UTC ISO string. With no offset the wall time is read as UTC. */
export function exifToUtcIso(wall: string, offset?: string): string {
  const base = Date.parse(`${wall}Z`)
  if (Number.isNaN(base)) throw new Error(`Invalid EXIF date ${wall}`)
  let shiftMs = 0
  if (offset) {
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset)
    if (m) shiftMs = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000
  }
  return new Date(base - shiftMs).toISOString()
}

/** Reads the capture date from a photo's EXIF. Never throws: an unreadable file gives `{}`. */
export async function readExif(file: Blob): Promise<ExifInfo> {
  try {
    return await readExifBytes(await readFileBytes(file))
  } catch {
    return {}
  }
}

/** The same, from bytes. Used by the server on the stored object, so the EXIF date is never taken from the client. */
export async function readExifBytes(bytes: Uint8Array): Promise<ExifInfo> {
  try {
    // reviveValues:false keeps the raw strings, so no local-time Date conversion happens.
    const tags = (await exifr.parse(bytes, { pick: ['DateTimeOriginal', 'OffsetTimeOriginal'], reviveValues: false })) as
      | Record<string, unknown>
      | undefined
    return {
      dateTimeOriginal: parseExifDate(tags?.DateTimeOriginal),
      offset: parseOffset(tags?.OffsetTimeOriginal),
    }
  } catch {
    return {}
  }
}

export type RetroFlag = 'no_exif_date' | 'date_after_lease_start' | 'date_in_future' | 'offset_unknown' | 'stripped_metadata_suspected' | 'no_document_date'

export const RETRO_FLAG_TEXT: Readonly<Record<RetroFlag, string>> = {
  no_exif_date: 'No capture date in the file. The date below was entered by you.',
  date_after_lease_start: 'Dated after the lease started, so it may not show the unit as you found it.',
  date_in_future: 'Dated in the future. Check the camera clock or enter the date yourself.',
  offset_unknown: 'No time zone in the file, so the time is read as UTC.',
  stripped_metadata_suspected: 'No metadata at all. Apps such as WhatsApp strip it.',
  no_document_date: 'No date was given for this document; the upload time is shown instead.',
}

/**
 * Consistency flags for a Tier 2 import. Pure: `nowISO` is passed in.
 * `capturedAtUtc` is the date being used (EXIF or self-entered).
 */
export function evaluateRetroFlags(args: {
  hasExifDate: boolean
  hasOffset: boolean
  capturedAtUtc?: string
  /** Null when the move-in date is not known; the after-move-in check is then skipped. */
  leaseStartISO: string | null
  nowISO: string
}): RetroFlag[] {
  const flags: RetroFlag[] = []
  if (!args.hasExifDate) flags.push('no_exif_date')
  if (args.hasExifDate && !args.hasOffset) flags.push('offset_unknown')
  if (args.capturedAtUtc) {
    const day = args.capturedAtUtc.slice(0, 10)
    if (args.leaseStartISO && day > args.leaseStartISO) flags.push('date_after_lease_start')
    if (Date.parse(args.capturedAtUtc) > Date.parse(args.nowISO)) flags.push('date_in_future')
  }
  return flags
}
