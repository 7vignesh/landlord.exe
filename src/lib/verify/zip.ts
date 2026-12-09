/**
 * The ClearDeposit bundle profile of ZIP: a strict, small subset that is easy to check and impossible to inflate.
 *
 *  - Method STORE only, so an entry's stored size is its real size (no decompression, no zip bombs).
 *  - No encryption, data descriptors, ZIP64, extra fields, comments, or bytes outside the entries and the directory.
 *  - Names are lowercase ASCII paths of at most three safe segments (see NAME_PATTERN): no `..`, no absolute
 *    or drive paths, no backslashes, no case-only duplicates.
 *  - Every local header is cross-checked against the central directory, and every CRC-32 is recomputed.
 *  - Writing is deterministic: sorted names, fixed 1980-01-01 timestamps, so equal inputs give equal bytes.
 *
 * The reader never touches a file system; callers receive bytes. Limits are checked before any entry is read.
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */

export class ZipError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ZipError'
    this.code = code
  }
}

export interface ZipLimits {
  maxArchiveBytes: number
  maxEntries: number
  maxEntryBytes: number
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxArchiveBytes: 260 * 1024 * 1024,
  maxEntries: 1000,
  maxEntryBytes: 30 * 1024 * 1024,
}

/** 1 to 3 segments of lowercase letters, digits, dot, underscore and hyphen; a segment starts with a letter or digit. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}(\/[a-z0-9][a-z0-9._-]{0,63}){0,2}$/
export const MAX_NAME_LENGTH = 200

export function isSafeEntryName(name: string): boolean {
  return name.length <= MAX_NAME_LENGTH && NAME_PATTERN.test(name) && !name.split('/').some((s) => s === '..' || s === '.')
}

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const LOCAL_HEADER = 30
const CENTRAL_HEADER = 46
const EOCD = 22
/** 1980-01-01 in DOS date format; time 00:00:00. */
const DOS_DATE = 0x0021
const DOS_TIME = 0

let crcTable: Uint32Array | undefined
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  name: string
  /** A view into the archive buffer. Do not mutate. */
  data: Uint8Array
  crc32: number
}

function ascii(bytes: Uint8Array): string | undefined {
  let s = ''
  for (const b of bytes) {
    if (b < 0x20 || b > 0x7e) return undefined
    s += String.fromCharCode(b)
  }
  return s
}

/** Reads and validates a bundle archive. Throws `ZipError` with a stable `code` on the first problem. */
export function readZip(archive: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipEntry[] {
  if (archive.length > limits.maxArchiveBytes) throw new ZipError('archive_too_large', 'The archive is larger than the verifier accepts.')
  if (archive.length < EOCD) throw new ZipError('not_a_zip', 'This is not a ZIP archive.')
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)

  const eocd = archive.length - EOCD
  if (view.getUint32(eocd, true) !== SIG_EOCD) {
    throw new ZipError('trailing_data', 'The archive has a comment, trailing bytes, or is not a ZIP archive.')
  }
  const disk = view.getUint16(eocd + 4, true)
  const cdDisk = view.getUint16(eocd + 6, true)
  const entriesHere = view.getUint16(eocd + 8, true)
  const entriesTotal = view.getUint16(eocd + 10, true)
  const cdSize = view.getUint32(eocd + 12, true)
  const cdOffset = view.getUint32(eocd + 16, true)
  const commentLength = view.getUint16(eocd + 20, true)
  if (entriesTotal === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError('zip64', 'ZIP64 archives are not supported.')
  if (disk !== 0 || cdDisk !== 0 || entriesHere !== entriesTotal) throw new ZipError('multi_disk', 'Multi-part archives are not supported.')
  if (commentLength !== 0) throw new ZipError('trailing_data', 'The archive has a comment.')
  if (entriesTotal > limits.maxEntries) throw new ZipError('too_many_entries', `The archive has more than ${limits.maxEntries} entries.`)
  if (cdOffset + cdSize !== eocd) throw new ZipError('bad_directory', 'The central directory is not where the archive says, or there is extra data.')

  const names = new Set<string>()
  const entries: { name: string; offset: number; size: number; crc: number }[] = []
  let p = cdOffset
  for (let i = 0; i < entriesTotal; i++) {
    if (p + CENTRAL_HEADER > eocd || view.getUint32(p, true) !== SIG_CENTRAL) throw new ZipError('bad_directory', 'A directory entry is damaged.')
    const madeBy = view.getUint16(p + 4, true)
    const flags = view.getUint16(p + 8, true)
    const method = view.getUint16(p + 10, true)
    const crc = view.getUint32(p + 16, true)
    const compressed = view.getUint32(p + 20, true)
    const size = view.getUint32(p + 24, true)
    const nameLength = view.getUint16(p + 28, true)
    const extraLength = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const diskStart = view.getUint16(p + 34, true)
    const externalAttrs = view.getUint32(p + 38, true)
    const offset = view.getUint32(p + 42, true)
    if (flags !== 0) throw new ZipError('unsupported_flags', 'Encrypted entries and data descriptors are not supported.')
    if (method !== 0) throw new ZipError('compressed', 'Compressed entries are not supported. Bundles are stored without compression.')
    if (compressed !== size || compressed === 0xffffffff) throw new ZipError('bad_directory', 'An entry has inconsistent sizes.')
    if (extraLength !== 0 || commentLen !== 0 || diskStart !== 0) throw new ZipError('unsupported_flags', 'Extra fields and comments are not supported.')
    if (madeBy >> 8 === 3 && ((externalAttrs >>> 16) & 0xf000) === 0xa000) throw new ZipError('symlink', 'Symbolic links are not allowed.')
    if (size > limits.maxEntryBytes) throw new ZipError('entry_too_large', 'An entry is larger than the verifier accepts.')
    if (p + CENTRAL_HEADER + nameLength > eocd) throw new ZipError('bad_directory', 'A directory entry is damaged.')
    const name = ascii(archive.subarray(p + CENTRAL_HEADER, p + CENTRAL_HEADER + nameLength))
    if (name === undefined || !isSafeEntryName(name)) throw new ZipError('unsafe_name', 'An entry name is not allowed (path traversal, absolute path, or unusual characters).')
    if (names.has(name)) throw new ZipError('duplicate_name', `The archive lists "${name}" more than once.`)
    names.add(name)
    entries.push({ name, offset, size, crc })
    p += CENTRAL_HEADER + nameLength
  }
  if (p !== eocd) throw new ZipError('bad_directory', 'The central directory has extra data.')

  // Entries must tile the space before the directory exactly: no overlap, no hidden bytes between them.
  const byOffset = [...entries].sort((a, b) => a.offset - b.offset)
  let expected = 0
  const out = new Map<string, ZipEntry>()
  let total = 0
  for (const e of byOffset) {
    if (e.offset !== expected) throw new ZipError('overlap_or_gap', 'Entries overlap or there are unaccounted bytes between them.')
    if (e.offset + LOCAL_HEADER > cdOffset || view.getUint32(e.offset, true) !== SIG_LOCAL) throw new ZipError('bad_local_header', 'A file header is damaged.')
    const lFlags = view.getUint16(e.offset + 6, true)
    const lMethod = view.getUint16(e.offset + 8, true)
    const lCrc = view.getUint32(e.offset + 14, true)
    const lComp = view.getUint32(e.offset + 18, true)
    const lSize = view.getUint32(e.offset + 22, true)
    const lNameLength = view.getUint16(e.offset + 26, true)
    const lExtra = view.getUint16(e.offset + 28, true)
    if (lFlags !== 0 || lMethod !== 0 || lExtra !== 0) throw new ZipError('bad_local_header', 'A file header disagrees with the directory.')
    if (lCrc !== e.crc || lComp !== e.size || lSize !== e.size || lNameLength !== e.name.length) throw new ZipError('bad_local_header', 'A file header disagrees with the directory.')
    const nameStart = e.offset + LOCAL_HEADER
    if (ascii(archive.subarray(nameStart, nameStart + lNameLength)) !== e.name) throw new ZipError('bad_local_header', 'A file header names a different file than the directory.')
    const dataStart = nameStart + lNameLength
    const dataEnd = dataStart + e.size
    if (dataEnd > cdOffset) throw new ZipError('bad_local_header', 'An entry runs past the end of the archive body.')
    const data = archive.subarray(dataStart, dataEnd)
    if (crc32(data) !== e.crc) throw new ZipError('crc_mismatch', `The data of "${e.name}" does not match its checksum.`)
    total += e.size
    if (total > limits.maxArchiveBytes) throw new ZipError('archive_too_large', 'The archive contents are larger than the verifier accepts.')
    out.set(e.name, { name: e.name, data, crc32: e.crc })
    expected = dataEnd
  }
  if (expected !== cdOffset) throw new ZipError('overlap_or_gap', 'There are unaccounted bytes before the directory.')
  // Return in directory order.
  const ordered = entries.map((e) => out.get(e.name)!)
  return ordered
}

/** The parts of a deterministic archive, so a caller can build a Blob without concatenating everything in memory. */
export function zipParts(files: ReadonlyMap<string, Uint8Array> | readonly { name: string; data: Uint8Array }[]): Uint8Array[] {
  const list = (files instanceof Map ? [...files].map(([name, data]) => ({ name, data })) : [...(files as readonly { name: string; data: Uint8Array }[])])
    .map((f) => ({ ...f }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  if (list.length > 0xfffe) throw new ZipError('too_many_entries', 'Too many files for a bundle.')
  const seen = new Set<string>()
  for (const f of list) {
    if (!isSafeEntryName(f.name)) throw new ZipError('unsafe_name', `"${f.name}" is not a valid bundle file name.`)
    if (seen.has(f.name)) throw new ZipError('duplicate_name', `"${f.name}" appears twice.`)
    seen.add(f.name)
    if (f.data.length > 0xfffffffe) throw new ZipError('entry_too_large', 'A file is too large for a bundle.')
  }

  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const enc = new TextEncoder()
  for (const f of list) {
    const name = enc.encode(f.name)
    const crc = crc32(f.data)
    const local = new Uint8Array(LOCAL_HEADER + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, SIG_LOCAL, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(10, DOS_TIME, true)
    lv.setUint16(12, DOS_DATE, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, f.data.length, true)
    lv.setUint32(22, f.data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, LOCAL_HEADER)
    parts.push(local, f.data)

    const c = new Uint8Array(CENTRAL_HEADER + name.length)
    const cv = new DataView(c.buffer)
    cv.setUint32(0, SIG_CENTRAL, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(12, DOS_TIME, true)
    cv.setUint16(14, DOS_DATE, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, f.data.length, true)
    cv.setUint32(24, f.data.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    c.set(name, CENTRAL_HEADER)
    central.push(c)
    offset += local.length + f.data.length
    if (offset > 0xfffffffe) throw new ZipError('archive_too_large', 'The bundle is too large (ZIP64 is not supported).')
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(EOCD)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, SIG_EOCD, true)
  ev.setUint16(8, list.length, true)
  ev.setUint16(10, list.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  return [...parts, ...central, end]
}

export function writeZip(files: ReadonlyMap<string, Uint8Array> | readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const parts = zipParts(files)
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
