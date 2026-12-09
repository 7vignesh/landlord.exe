import { describe, expect, it } from 'vitest'
import { evaluateRetroFlags, exifToUtcIso, parseExifDate, readExif } from './exif'

/** A minimal but valid JPEG whose EXIF holds DateTimeOriginal and OffsetTimeOriginal. */
function jpegWithExif(dateTimeOriginal?: string, offset?: string): Uint8Array {
  const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)).concat(0))
  const entries: { tag: number; data: Uint8Array }[] = []
  if (dateTimeOriginal) entries.push({ tag: 0x9003, data: ascii(dateTimeOriginal) })
  if (offset) entries.push({ tag: 0x9011, data: ascii(offset) })

  const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff]
  const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]

  // TIFF (big-endian): header, IFD0 with one pointer to the Exif IFD, then the Exif IFD and its values.
  const ifd0Offset = 8
  const exifIfdOffset = ifd0Offset + 2 + 12 + 4
  const valuesStart = exifIfdOffset + 2 + entries.length * 12 + 4
  const ifd0 = [...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfdOffset), ...u32(0)]
  let cursor = valuesStart
  const exifEntries: number[] = []
  const values: number[] = []
  for (const e of entries) {
    exifEntries.push(...u16(e.tag), ...u16(2), ...u32(e.data.length), ...u32(cursor))
    values.push(...e.data)
    cursor += e.data.length
  }
  const exifIfd = [...u16(entries.length), ...exifEntries, ...u32(0)]
  const tiff = [0x4d, 0x4d, 0x00, 0x2a, ...u32(ifd0Offset), ...ifd0, ...exifIfd, ...values]
  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0, 0]
  const app1Length = 2 + exifHeader.length + tiff.length
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, ...u16(app1Length), ...exifHeader, ...tiff, 0xff, 0xd9])
}

describe('parseExifDate', () => {
  it('converts the EXIF format to an ISO wall-clock time', () => {
    expect(parseExifDate('2023:09:02 18:20:11')).toBe('2023-09-02T18:20:11')
  })
  it('rejects blanks, zero dates and non-strings', () => {
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined()
    expect(parseExifDate('')).toBeUndefined()
    expect(parseExifDate('yesterday')).toBeUndefined()
    expect(parseExifDate(42)).toBeUndefined()
    expect(parseExifDate('2023:13:02 18:20:11')).toBeUndefined()
  })
})

describe('exifToUtcIso', () => {
  it('applies the camera offset', () => {
    expect(exifToUtcIso('2023-09-02T18:20:11', '+05:30')).toBe('2023-09-02T12:50:11.000Z')
    expect(exifToUtcIso('2023-09-02T01:00:00', '-04:00')).toBe('2023-09-02T05:00:00.000Z')
  })
  it('reads the wall time as UTC when there is no offset', () => {
    expect(exifToUtcIso('2023-09-02T18:20:11')).toBe('2023-09-02T18:20:11.000Z')
  })
})

describe('readExif (real bytes through exifr)', () => {
  it('reads DateTimeOriginal and OffsetTimeOriginal from a JPEG', async () => {
    const file = new Blob([jpegWithExif('2023:09:02 18:20:11', '+05:30') as BlobPart], { type: 'image/jpeg' })
    expect(await readExif(file)).toEqual({ dateTimeOriginal: '2023-09-02T18:20:11', offset: '+05:30' })
  })
  it('reads a date with no offset', async () => {
    const file = new Blob([jpegWithExif('2024:01:15 09:05:00') as BlobPart], { type: 'image/jpeg' })
    expect(await readExif(file)).toEqual({ dateTimeOriginal: '2024-01-15T09:05:00', offset: undefined })
  })
  it('returns an empty result when there is no EXIF or the file is not an image', async () => {
    expect(await readExif(new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xd9) as BlobPart]))).toEqual({
      dateTimeOriginal: undefined,
      offset: undefined,
    })
    expect(await readExif(new Blob(['not an image']))).toEqual({ dateTimeOriginal: undefined, offset: undefined })
  })
})

describe('evaluateRetroFlags', () => {
  const base: { leaseStartISO: string | null; nowISO: string } = { leaseStartISO: '2023-09-01', nowISO: '2026-01-01T00:00:00.000Z' }
  it('has no flags for a normal EXIF date on or before the lease start', () => {
    expect(evaluateRetroFlags({ ...base, hasExifDate: true, hasOffset: true, capturedAtUtc: '2023-09-01T10:00:00.000Z' })).toEqual([])
  })
  it('flags a date after the lease start', () => {
    expect(evaluateRetroFlags({ ...base, hasExifDate: true, hasOffset: true, capturedAtUtc: '2023-09-02T10:00:00.000Z' })).toEqual(['date_after_lease_start'])
  })
  it('flags a date in the future', () => {
    const flags = evaluateRetroFlags({ ...base, hasExifDate: true, hasOffset: true, capturedAtUtc: '2027-01-01T00:00:00.000Z' })
    expect(flags).toContain('date_in_future')
  })
  it('flags a missing EXIF date and a missing offset', () => {
    expect(evaluateRetroFlags({ ...base, hasExifDate: false, hasOffset: false, capturedAtUtc: '2023-08-30T12:00:00.000Z' })).toEqual(['no_exif_date'])
    expect(evaluateRetroFlags({ ...base, hasExifDate: true, hasOffset: false, capturedAtUtc: '2023-08-30T12:00:00.000Z' })).toEqual(['offset_unknown'])
  })

  it('skips the after-move-in check when the move-in date is not known', () => {
    expect(evaluateRetroFlags({ ...base, leaseStartISO: null, hasExifDate: true, hasOffset: true, capturedAtUtc: '2024-05-01T10:00:00.000Z' })).toEqual([])
  })
})
